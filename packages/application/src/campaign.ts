import { canonical, resolve, changeBundle, type Context } from '@cn2/core';
import { CATALOG } from '@cn2/modules';
import { StudioRequest, lintScenario, type StudioIndex, type StudioResult, type Package, type WorldTemplate, type Scenario } from '@cn2/contracts';
import type { Ports } from './ports.ts';
import { readTemplate } from './studio.ts';

export function studioIndex(ctx: Context, p: Ports): StudioIndex {
    const catalog = [...new Set(CATALOG.modules.map(x => x.id))].map(id => {
        const versions = [...CATALOG.versions(id)];
        return { id, versions, required: Object.keys(CATALOG.get(id, versions.at(-1)!)!.requires ?? {}) };
    });
    const chosen = new Set([...CATALOG.base.map(x => x.id), 'gear']);
    for (const id of chosen) for (const dep of catalog.find(x => x.id === id)!.required) chosen.add(dep);
    return { items: p.library.scenarios(ctx.accountId), catalog,
        recommended: catalog.filter(x => chosen.has(x.id)).map(x => ({ id: x.id, version: x.versions.at(-1)! })) };
}
export const readEdition = (ctx: Context, p: Ports, id: string, version?: number) => p.library.edition(ctx.accountId, id, version);
const refuse = (...reasons: string[]): StudioResult => ({ kind: 'refused', reasons });

export const packageChecksum = (p: Ports, payload: Package['payload']) => p.library.digest(canonical(payload));

function publicData(s: Scenario, w: WorldTemplate): Package['payload'] {
    const places = w.places.filter(x => !x.hidden), visible = new Set(places.map(x => x.id));
    return { format: 'continuum-2/scenario@1', scenario: { ...s, secret: '' },
        world: { title: w.title, calendar: w.calendar, places, rules: w.rules.filter(x => x.shared),
            routes: w.routes.filter(x => visible.has(x.from) && visible.has(x.to)),
            people: w.people.filter(x => visible.has(x.home) && s.cast.some(c => c.actor === x.id)) } };
}

export function packageEdition(ctx: Context, p: Ports, id: string, version: number): Package | null {
    const item = readEdition(ctx,p,id,version);
    if (!item) return null;
    const w = readTemplate(ctx,p,item.pin.id,item.pin.version)!.body;
    const payload = publicData(item.scenario,w);
    if (lintScenario(payload.scenario,payload.world).length) return null;
    const bytes = canonical(payload);
    const privateWords = [item.scenario.secret, ...w.rules.filter(x => !x.shared).map(x => x.text), ...w.places.filter(x => x.hidden).map(x => x.name)];
    if (privateWords.some(word => word && bytes.includes(JSON.stringify(word).slice(1,-1)))) return null;
    return { payload, checksum: packageChecksum(p,payload) };
}

export function stageScenario(ctx: Context, p: Ports, input: unknown): StudioResult {
    const checked = StudioRequest.safeParse(input);
    if (!checked.success) return refuse(...checked.error.issues.slice(0,8).map(i => i.path.join('.') + ' - ' + i.message));
    const { id, base, source, approve } = checked.data;
    const s = source.kind === 'author' ? source.scenario : source.bundle.payload.scenario;
    const world = source.kind === 'author' ? readTemplate(ctx,p,source.pin.id,source.pin.version)?.body : source.bundle.payload.world;
    if (!world) return refuse('That world edition is unavailable.');
    if (source.kind === 'import') {
        const serialized = canonical(source.bundle.payload);
        if (packageChecksum(p,source.bundle.payload) !== source.bundle.checksum) return refuse('Package checksum mismatch.');
        if (canonical(publicData(s,world)) !== serialized) return refuse('Packages must contain public data only.');
    }
    const reasons = lintScenario(s,world);
    for (const name of [...CATALOG.base.map(x => x.id), ...(s.vehicle ? ['gear'] : [])]) {
        if (!s.modules.some(x => x.id === name)) reasons.push('Missing module: ' + name);
    }
    const resolution = resolve(CATALOG,s.modules);
    if (!resolution.ok) return refuse(...reasons, ...resolution.problems.map(x => x.message));
    if (reasons.length) return refuse(...reasons);
    const receipt = p.library.digest(canonical({ id, base, source, world }));
    return p.library.atomic(() => {
        const old = readEdition(ctx,p,id);
        if (approve && approve === receipt && old?.receipt === receipt) return { kind: 'saved', edition: old };
        if ((old?.version ?? 0) !== base) return refuse('A newer edition exists. Reopen it or install as a new campaign.');
        const before = old?.scenario.modules ?? [];
        try {
            const prior = changeBundle(CATALOG, {}, {}, [], before);
            changeBundle(CATALOG, prior.world, prior.dormant, before, s.modules);
        } catch { return refuse('The module change could not be rehearsed. The previous edition is intact.'); }
        if (!approve) {
            const changes = [...new Set([...before,...s.modules].map(x => x.id))].flatMap(key => {
                const a = before.find(x => x.id === key)?.version, b = s.modules.find(x => x.id === key)?.version;
                return a === b ? [] : [key + ' ' + (a ?? 'off') + ' -> ' + (b ?? 'off')];
            });
            if (old) for (const k of Object.keys(s) as Array<keyof Scenario>) {
                if (k !== 'modules' && canonical(s[k]) !== canonical(old.scenario[k])) changes.push('Changed ' + k);
            }
            if (source.kind === 'import') changes.push('Install a separate public world copy');
            else if (!old || canonical(source.pin) !== canonical(old.pin)) changes.push('Pin ' + world.title + ' version ' + source.pin.version);
            return { kind: 'preview', approve: receipt, changes, order: resolution.order, scenario: s, world };
        }
        if (approve !== receipt) return refuse('The preview changed. Review it again.');
        const pin = source.kind === 'author' ? source.pin : { id: p.ids.next(), version: 1 };
        if (source.kind === 'import') p.library.appendTemplate(ctx.accountId, { ...pin, body: world });
        const edition = { id, version: base+1, scenario: s, pin, receipt };
        p.library.appendEdition(ctx.accountId, edition);
        return { kind: 'saved', edition };
    });
}
