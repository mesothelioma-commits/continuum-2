// Provider keys (docs/SECURITY-AND-PRIVACY.md): kept in one file beside the database, readable only by the server's
// user, never in the database, so no backup, export or copy of a story's data holds one.
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { Secrets } from '@cn2/application';

export function fileSecrets(file: string): Secrets {
    const read = (): Record<string, string> => {
        if (!existsSync(file)) return {};
        try { return JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>; }
        catch { throw new Error(`${file} cannot be read as a key file`); } // never with its contents
    };
    let keys = read();
    const write = (next: Record<string, string>) => {
        const tmp = `${file}.new`;
        writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 });
        renameSync(tmp, file);
        chmodSync(file, 0o600);
        keys = next;
    };
    return {
        has: id => Object.hasOwn(keys, id),
        get: id => (Object.hasOwn(keys, id) ? keys[id]! : null),
        set: (id, key) => write({ ...keys, [id]: key }),
        delete: id => { if (Object.hasOwn(keys, id)) write(Object.fromEntries(Object.entries(keys).filter(([k]) => k !== id))); },
    };
}
/** Keys kept only while the process runs (tests, and a server given no key file). */
export function memorySecrets(): Secrets {
    const keys = new Map<string, string>();
    return { has: id => keys.has(id), get: id => keys.get(id) ?? null, set: (id, k) => { keys.set(id, k); }, delete: id => { keys.delete(id); } };
}
