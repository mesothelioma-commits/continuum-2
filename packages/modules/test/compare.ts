// Observations are JSON. The runner's elapsed time is outside the compared value.
// Preserve narrative time, ordered effects, identity, permission and every nested field.
import { createHash } from 'node:crypto';

export function fingerprint(sample: { elapsedMs?: number; value: unknown }): string {
    function encode(x: unknown): string {
        if (Array.isArray(x)) return '[' + x.map(encode).join(',') + ']';
        if (x && typeof x === 'object') {
            if (Object.getPrototypeOf(x) !== Object.prototype) throw new Error('Non-JSON record');
            const record = x as Record<string, unknown>;
            return '{' + Object.keys(record).sort().map(k => JSON.stringify(k) + ':' + encode(record[k])).join(',') + '}';
        }
        if (x === null || typeof x === 'boolean' || typeof x === 'string' || Number.isFinite(x)) return JSON.stringify(x);
        throw new Error('Non-JSON observation');
    }
    return createHash('sha256').update(encode(sample.value)).digest('hex');
}
