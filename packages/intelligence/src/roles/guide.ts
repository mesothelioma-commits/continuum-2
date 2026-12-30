// What a model may propose, generated from the installed modules (P08.2): each operation open to the role 'model', its
// fields and what it is for. Nothing here is written by hand, so a prompt never offers an operation the story refuses.
import { runtime, type Bundle, type Catalog } from '@cn2/core';
import { z } from 'zod';

export type GuideEntry = Readonly<{ payload?: z.ZodType; kind: string; schema: number; module: string; fields: string; summary: string; text: string }>;
type J = { type?: string | string[]; enum?: unknown[]; const?: unknown; anyOf?: J[]; oneOf?: J[]; properties?: Record<string, J>; required?: string[]; items?: J; additionalProperties?: J | boolean };

function shape(j: J, depth = 0): string {
    if (j.const !== undefined) return JSON.stringify(j.const);
    if (j.enum) return j.enum.length > 14 ? `${j.enum.slice(0, 14).join('|')}|…` : j.enum.join('|');
    const any = j.anyOf ?? j.oneOf;
    if (any) return any.length > 3 && any.some(x => x.type === 'object') ? 'any' : [...new Set(any.map(x => shape(x, depth)))].join(' or ');
    if (j.type === 'array') return `[${j.items ? shape(j.items, depth + 1) : ''}]`;
    if (j.type === 'object') {
        if (j.properties && depth < 4) return `{${Object.entries(j.properties).map(([k, v]) => `${k}${j.required?.includes(k) ? '' : '?'}: ${shape(v, depth + 1)}`).join(', ')}}`;
        return typeof j.additionalProperties === 'object' ? `{name: ${shape(j.additionalProperties, depth + 1)}}` : '{}';
    }
    return Array.isArray(j.type) ? j.type.join(' or ') : j.type === 'string' ? 'text' : j.type === 'integer' ? 'whole number' : j.type ?? 'any';
}

const made = new WeakMap<Catalog, Map<string, readonly GuideEntry[]>>();
export function operationGuide(cat: Catalog, bundle: Bundle): readonly GuideEntry[] {
    const key = bundle.map(b => `${b.id}@${b.version}`).join(' '), mine = made.get(cat) ?? new Map<string, readonly GuideEntry[]>();
    made.set(cat, mine);
    const known = mine.get(key);
    if (known) return known;
    const out: GuideEntry[] = [];
    for (const [module, m] of runtime(cat, bundle).active) for (const [kind, c] of Object.entries(m.def.commands)) {
        if (!c.permissions.includes('model')) continue;
        const fields = shape(z.toJSONSchema(c.payload as z.ZodType, { unrepresentable: 'any', io: 'input' }) as J);
        out.push({ kind, payload: c.payload as z.ZodType, schema: c.schema, module, fields, summary: c.summary, text: `${kind} ${fields}: ${c.summary}` });
    }
    out.sort((a, b) => a.kind.localeCompare(b.kind));
    mine.set(key, out);
    return out;
}
