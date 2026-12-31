// Environment validation (P03.2). Everything the server reads from its environment is declared here and checked
// at startup; all problems are reported together. No AI key and nothing from SillyTavern is required (ADR-0003
// point 8): model connections are added later through the owner's settings, not the environment.
import { isAbsolute } from 'node:path';
import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform(v => v === 'true');

export const ConfigSchema = z.object({
    CN2_DATA_DIR: z.string().min(1).refine(isAbsolute, 'must be an absolute path'),
    CN2_LISTEN_HOST: z.string().min(1).default('127.0.0.1'),
    CN2_LOCAL_OWNER: z.string().trim().min(1).max(100).optional(),
    CN2_PORT: z.coerce.number().int().min(0).max(65535).default(5280),
    CN2_LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    CN2_TRUST_PROXY: bool.default(false),
    CN2_PUBLIC_ORIGIN: z.url().optional(),
    CN2_SESSION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    CN2_MOCK_PROVIDER: bool.default(false),
    CN2_MOCK_TOKEN_MS: z.coerce.number().int().min(0).max(5000).default(30),
    CN2_INTEGRATIONS_FILE: z.string().refine(isAbsolute, 'must be an absolute path').optional(),
    CN2_WEB_ROOT: z.string().refine(isAbsolute, 'must be an absolute path').optional(),
});
export type Config = Readonly<{
    dataDir: string; host: string; port: number; logLevel: z.infer<typeof ConfigSchema>['CN2_LOG_LEVEL']; trustProxy: boolean; publicOrigin: string | null;
    sessionDays: number; mockProvider: boolean; mockTokenMs: number; webRoot: string | null; integrations?: string; localOwner?: string;
}>;

export type ConfigResult = { ok: true; config: Config } | { ok: false; problems: string[] };

export function loadConfig(env: Readonly<Record<string, string | undefined>>): ConfigResult {
    const known = new Set(Object.keys(ConfigSchema.shape));
    const unknown = Object.keys(env).filter(k => k.startsWith('CN2_') && !known.has(k)).map(k => `${k}: not a setting (a typo?)`);
    const picked = Object.fromEntries([...known].flatMap(k => (env[k] === undefined || env[k] === '' ? [] : [[k, env[k]]])));
    const r = ConfigSchema.safeParse(picked);
    const problems = [...unknown, ...(r.success ? [] : r.error.issues.map(i => `${i.path.join('.')}: ${i.message}`))];
    if (!r.success || problems.length) return { ok: false, problems };
    const c = r.data;
    return { ok: true, config: Object.freeze({ ...(c.CN2_LOCAL_OWNER ? {localOwner:c.CN2_LOCAL_OWNER} : {}), dataDir: c.CN2_DATA_DIR, host: c.CN2_LISTEN_HOST, port: c.CN2_PORT, logLevel: c.CN2_LOG_LEVEL, trustProxy: c.CN2_TRUST_PROXY, publicOrigin: c.CN2_PUBLIC_ORIGIN ?? null, sessionDays: c.CN2_SESSION_DAYS, mockProvider: c.CN2_MOCK_PROVIDER, mockTokenMs: c.CN2_MOCK_TOKEN_MS, webRoot: c.CN2_WEB_ROOT ?? null, ...(c.CN2_INTEGRATIONS_FILE ? { integrations: c.CN2_INTEGRATIONS_FILE } : {}) }) };
}
