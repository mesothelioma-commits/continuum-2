import { canonical, type Context } from '@cn2/core';
import { CATALOG } from '@cn2/modules';
import type { Dependencies, StoryContents } from '@cn2/contracts';
import { packageEdition, stageScenario } from './campaign.ts';
import type { Ports } from './ports.ts';

function modulesOf(s: StoryContents) {
    const unique = new Map<string,{ id: string; version: string }>();
    const include = ({ id,version }: { id:string; version:string }) => unique.set(id + '@' + version,{ id,version });
    CATALOG.base.forEach(include);
    for (const event of s.events) if (event.body.type === 'modules.changed') event.body.bundle.forEach(include);
    return [...unique.values()];
}

export function attachPackage(ctx: Context,p: Ports,story: string,pin: { id:string; version:number }): boolean {
    return p.archive.atomic(() => {
        const member = p.stories.listFor(ctx.accountId,story)[0];
        if (member?.role !== 'owner' || member.trashedAt || !packageEdition(ctx,p,pin.id,pin.version)) return false;
        const old = p.archive.packageOf(story,ctx.accountId);
        if (old) return old.id === pin.id && old.version === pin.version;
        p.archive.pin(story,ctx.accountId,pin.id,pin.version);
        return true;
    });
}

export function collect(ctx: Context,p: Ports,id: string,s: StoryContents,includeBytes: boolean): Dependencies {
    const pin = p.archive.packageOf(id,ctx.accountId);
    const campaign = pin && packageEdition(ctx,p,pin.id,pin.version);
    if (pin && !campaign) throw new Error('Pinned scenario unavailable');
    const d: Dependencies = { modules:modulesOf(s), worlds:[], campaign, pictures:[], bytes:{} };
    for (const branch of s.branches) {
        const m = p.worlds.member(branch.id);
        if (m) {
            const world = p.worlds.get(m.worldId);
            if (!world || world.ownerId !== ctx.accountId) throw new Error('World unavailable');
            d.worlds.push({ id:m.worldId, branch:branch.id, name:world.name, readRevision:m.readRev });
        }
        for (const x of p.assets.list(id,ctx.accountId,branch.id)) {
            // Pending submissions, provider identifiers and prompts never travel.
            if (!x.hash) continue;
            const { caption, hash, at, source, head } = x;
            d.pictures.push({ linked: x.status === 'ready', id:x.id, branch:branch.id, caption, hash, at, source, head, labels:x.labels ?? [],
                purpose:x.purpose ?? 'reference', family:x.family ?? x.id, version:x.version ?? 1,
                selected:x.selected ?? true, archived:x.archived ?? false, ...(x.seed === undefined ? {} : { seed:x.seed }) });
            if (includeBytes && x.status === 'ready' && !d.bytes[hash]) {
                const png = p.assets.bytes(id,hash);
                if (png) d.bytes[hash] = png;
            }
        }
    }
    return d;
}

export function dependencyProblem(ctx: Context,p: Ports,s: StoryContents) {
    const d = s.dependencies;
    if (!d) return null;
    const modules = modulesOf(s);
    for (const x of [...modules,...d.modules]) if (!CATALOG.get(x.id,x.version)) return 'cannot be played here. Missing module ' + x.id + '@' + x.version;
    if (canonical(d.modules) !== canonical(modules)) return 'module list differs from history';
    const branches = new Set(s.branches.map(b => b.id)), worlds = new Map<string,string>(), linked = new Set<string>();
    for (const m of d.worlds) {
        if (!branches.has(m.branch) || linked.has(m.branch) || (worlds.has(m.id) && worlds.get(m.id) !== m.name)) return 'invalid world link for ' + m.name;
        linked.add(m.branch); worlds.set(m.id,m.name);
    }
    const pictures = new Set<string>(), hashes = new Set<string>(), versions = new Set<string>(), selected = new Set<string>();
    for (const x of d.pictures) {
        const family = x.branch + '/' + x.family, v = family + '/' + x.version;
        if (!branches.has(x.branch) || pictures.has(x.id) || versions.has(v) || (x.selected && selected.has(family))) return 'invalid picture link for ' + x.caption;
        pictures.add(x.id); if (x.linked) hashes.add(x.hash); versions.add(v);
        if (x.selected) selected.add(family);
    }
    for (const [key,png] of Object.entries(d.bytes)) {
        if (!hashes.has(key)) return 'unreferenced picture bytes';
        try {
            const clean = p.archive.validatePicture(png);
            if (clean.hash !== key || clean.png !== png) return 'picture checksum mismatch for ' + key;
        } catch { return 'damaged picture ' + key; }
    }
    if (d.campaign) {
        const r = stageScenario(ctx,p,{ id:p.ids.next(), base:0, source:{ kind:'import',bundle:d.campaign } });
        if (r.kind !== 'preview') return 'invalid scenario ' + d.campaign.payload.scenario.title + (r.kind === 'refused' ? ' - ' + r.reasons.join(', ') : '');
    }
    return null;
}

/** Inside the same transaction as archive.write. Never reconnect a copy to the original publication network. */
export function restoreDependencies(ctx: Context,p: Ports,story: string,d: Dependencies,ids: Map<string,string>) {
    const at = ctx.now.toISOString(), worlds = new Map<string,string>();
    for (const w of d.worlds) {
        let world = worlds.get(w.id);
        if (!world) {
            world = p.ids.next(); worlds.set(w.id,world);
            p.worlds.create({ id:world,name:w.name,ownerId:ctx.accountId,createdAt:at });
            p.worlds.pause(world,true);
        }
        const branchId = ids.get(w.branch)!, head = p.history.branch(branchId)!.head;
        p.worlds.save({ storyId:story,branchId,worldId:world,mode:'alternate',atRev:0,writer:null,
            sinceSeq:head,publishedSeq:head,syncedSeq:head,readRev:0,choices:{},joinedAt:at });
    }
    for (const [hash,png] of Object.entries(d.bytes)) p.assets.put(story,hash,png);
    const fresh = new Map(d.pictures.map(x => [x.id,p.ids.next()]));
    for (const x of d.pictures) {
        const branch = ids.get(x.branch)!;
        const { id, family, seed, labels, purpose, linked, ...rest } = x;
        if (!fresh.has(family)) fresh.set(family,p.ids.next());
        p.assets.save({ ...rest, story, id:fresh.get(id)!, branch, family:fresh.get(family)!, owner:ctx.accountId, epoch:ctx.authEpoch,
            labels:labels ?? [], purpose:purpose ?? 'reference', ...(seed === undefined ? {} : { seed }),
            status:linked && d.bytes[x.hash] ? 'ready' : 'missing', note:linked && d.bytes[x.hash] ? '' : 'Relink the matching picture.',
            request:'', remote:null, prompt:'' });
    }
    if (d.campaign) {
        const input = { id:p.ids.next(), base:0, source:{ kind:'import',bundle:d.campaign } };
        const plan = stageScenario(ctx,p,input);
        if (plan.kind !== 'preview') throw new Error('Scenario preview failed');
        const result = stageScenario(ctx,p,{ ...input,approve:plan.approve });
        if (result.kind !== 'saved') throw new Error('Scenario restore failed');
        p.archive.pin(story,ctx.accountId,result.edition.id,result.edition.version);
    }
}
