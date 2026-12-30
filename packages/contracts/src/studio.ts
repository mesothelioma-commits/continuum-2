import { z } from 'zod';

const name = z.string().trim().min(1).max(100);
const id = z.uuid();
const named = { id, name };
const place = z.strictObject({ ...named, hidden: z.boolean() });
const route = z.strictObject({ id, from: id, to: id, minutes: z.int().min(1).max(525600), bothWays: z.boolean() });
const person = z.strictObject({ ...named, home: id, institution: z.string().trim().max(100) });
const rule = z.strictObject({ id, text: z.string().trim().min(1).max(500), shared: z.boolean() });

/** Author-only data. A shared rule is eligible for review, never published on save. */
export const WorldTemplate = z.strictObject({
    title: name,
    calendar: z.strictObject({ name, firstYear: z.int().min(-99999).max(99999), months: z.array(z.int().min(1).max(365)).min(1).max(24), week: z.int().min(1).max(30) }),
    places: z.array(place).min(1).max(2000), routes: z.array(route).max(6000),
    people: z.array(person).max(200), rules: z.array(rule).max(100),
}).superRefine((world, ctx) => {
    const seen = new Set<string>(), places = new Set(world.places.map(p => p.id));
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    for (const group of ['places', 'routes', 'people', 'rules'] as const) {
        world[group].forEach((row, i) => {
            if (seen.has(row.id)) issue([group, i, 'id'], 'This identifier is already in use.');
            seen.add(row.id);
        });
    }
    const names = new Set<string>();
    world.places.forEach((p, i) => {
        const key = p.name.normalize('NFKC').toLowerCase();
        if (names.has(key)) issue(['places', i, 'name'], 'Give each place a distinct name.');
        names.add(key);
    });
    world.routes.forEach((r, i) => {
        for (const end of ['from', 'to'] as const) if (!places.has(r[end])) issue(['routes', i, end], 'Choose an existing place.');
        if (r.from === r.to) issue(['routes', i, 'to'], 'Choose a different destination.');
    });
    world.people.forEach((p, i) => {
        if (!places.has(p.home)) issue(['people', i, 'home'], 'Choose an existing home.');
    });
});
export type WorldTemplate = z.infer<typeof WorldTemplate>;
export const SaveWorld = z.strictObject({ base: z.int().nonnegative(), body: WorldTemplate });
export type WorldEdition = { id: string; version: number; body: WorldTemplate };
export type WorldIndex = Array<{ id: string; version: number; title: string }>;
