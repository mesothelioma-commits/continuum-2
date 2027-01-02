import { z } from 'zod';
import { WorldTemplate } from './studio.ts';
export * from './guided.ts';

const id = z.uuid(), short = z.string().trim().min(1).max(100), text = z.string().trim().min(1).max(800);
const modulePin = z.strictObject({ id: short, version: short });
const choice = z.strictObject({ label: short, target: id, consequence: text, completesSide: z.boolean(), recoverVehicle: z.boolean() });
const scene = z.strictObject({ id, title: short, objective: text, ending: z.string().trim().max(500), choices: z.array(choice).max(12) });
const coordinate = z.int().min(0).max(100);
const mark = z.strictObject({ id, label: short, parent: id.nullable(), x: coordinate, y: coordinate, shape: z.enum(['circle','square']), detail: text });
export const Scenario = z.strictObject({
    title: short, rights: short, start: id, day: z.int().positive().max(100000), vehicle: z.string().trim().max(100),
    side: z.string().trim().max(300), secret: z.string().trim().max(800),
    cast: z.array(z.strictObject({ actor: id, role: short, goal: text, hour: z.int().min(0).max(23) })).max(50),
    scenes: z.array(scene).min(3).max(60), marks: z.array(mark).max(40), modules: z.array(modulePin).min(1).max(150),
});
export type Scenario = z.infer<typeof Scenario>;
export type Scene = Scenario['scenes'][number];
export type Mark = Scenario['marks'][number];
export const Pin = z.strictObject({ id, version: z.int().positive() });
const payload = z.strictObject({ format: z.literal('continuum-2/scenario@1'), scenario: Scenario, world: WorldTemplate });
const checksum = z.string().regex(/^[a-f0-9]{64}$/);
export const Package = z.strictObject({ payload, checksum });
export type Package = z.infer<typeof Package>;
export const StudioRequest = z.strictObject({
    id, base: z.int().nonnegative(),
    source: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('author'), pin: Pin, scenario: Scenario }),
        z.strictObject({ kind: z.literal('import'), bundle: Package }),
    ]),
    approve: checksum.optional(),
});
export type StudioRequest = z.infer<typeof StudioRequest>;
export type Edition = { id: string; version: number; pin: z.infer<typeof Pin>; scenario: Scenario; receipt: string };
export type StudioIndex = {
    items: Array<{ id: string; title: string; version: number }>;
    catalog: Array<{ id: string; versions: string[]; required: string[] }>;
    recommended: Scenario['modules'];
};
export type StudioResult = { kind: 'refused'; reasons: string[] } | { kind: 'saved'; edition: Edition }
    | { kind: 'preview'; approve: string; changes: string[]; order: string[]; scenario: Scenario; world: WorldTemplate };

/** Acyclic graph. The first scene is the entry point. */
export function lintScenario(s: Scenario, world: WorldTemplate): string[] {
    const errors: string[] = [], ids = new Set<string>(), cast = new Set<string>();
    if (!world.places.some(x => x.id === s.start && !x.hidden)) errors.push('Choose a visible starting place.');
    for (const role of s.cast) {
        if (!world.people.some(x => x.id === role.actor)) errors.push('Choose a resident for each role.');
        if (cast.has(role.actor)) errors.push('Assign each resident only once.');
        cast.add(role.actor);
    }
    const seen = new Set<string>(), visiting = new Set<string>(), endings = new Set<string>();
    for (const x of [...s.scenes, ...s.marks]) {
        if (ids.has(x.id)) errors.push('Repeated scene or marker ID.');
        ids.add(x.id);
    }
    function visit(key: string) {
        if (visiting.has(key)) { errors.push('A choice loops back to an earlier scene.'); return; }
        if (seen.has(key)) return;
        const x = s.scenes.find(row => row.id === key);
        if (!x) { errors.push('A choice has no destination.'); return; }
        visiting.add(key);
        if (!!x.ending === !!x.choices.length) errors.push(x.title + ' needs either choices or an ending.');
        if (x.ending) endings.add(x.ending);
        const labels = new Set<string>();
        for (const c of x.choices) {
            if (labels.has(c.label)) errors.push(x.title + ' has duplicate choices.');
            labels.add(c.label);
            if (c.completesSide && !s.side) errors.push('Name the side objective or remove its effect.');
            if (c.recoverVehicle && !s.vehicle) errors.push('Name the vehicle or remove its effect.');
            visit(c.target);
        }
        visiting.delete(key); seen.add(key);
    }
    visit(s.scenes[0]!.id);
    for (const x of s.scenes) if (!seen.has(x.id)) errors.push('Unreachable scene: ' + x.title);
    if (endings.size < 2) errors.push('Provide two different reachable endings.');
    if (s.side && !s.scenes.some(x => x.choices.some(c => c.completesSide))) errors.push('Give a choice the side objective.');
    for (const m of s.marks) {
        if (m.parent && !s.marks.some(x => x.id === m.parent && !x.parent && x.id !== m.id)) errors.push('Missing room for ' + m.label);
        if (s.marks.some(x => x !== m && x.parent === m.parent && (x.label === m.label || (Math.abs(x.x-m.x)<12 && Math.abs(x.y-m.y)<20)))) errors.push('Separate and label the markers near ' + m.label);
    }
    return [...new Set(errors)];
}

// Only local sandbox state. A path through a validated, finite graph settles each effect once.
export function rehearse(s: Scenario, path: number[]) {
    let current = s.scenes[0]!, side = false, recovered = false;
    const effects: string[] = [];
    for (const i of path) {
        const c = current.choices[i];
        if (!c) throw new Error('That choice is unavailable.');
        effects.push(c.consequence);
        side ||= c.completesSide; recovered ||= c.recoverVehicle;
        current = s.scenes.find(x => x.id === c.target)!;
    }
    return { current, effects, side, recovered };
}
