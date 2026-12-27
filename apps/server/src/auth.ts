// Passwords, session tokens and cookies (P03.3). Passwords are hashed with scrypt; session tokens are random and
// only their SHA-256 hash is stored, so a copy of the database cannot be used to sign in.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const scrypt = (pw: string, salt: Buffer, len: number, o: ScryptOptions) =>
    new Promise<Buffer>((res, rej) => scryptCb(pw, salt, len, o, (e, k) => (e ? rej(e) : res(k))));

const N = 2 ** 15, R = 8, P = 1, LEN = 32, MAXMEM = 64 * 1024 * 1024;

export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await scrypt(password.normalize('NFC'), salt, LEN, { N, r: R, p: P, maxmem: MAXMEM });
    return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

// Checked against when the name is unknown, so a wrong name and a wrong password take the same time.
const DUMMY = `scrypt$${N}$${R}$${P}$${Buffer.alloc(16).toString('base64url')}$${Buffer.alloc(LEN).toString('base64url')}`;

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
    const [kind, n, r, p, salt, key] = (stored ?? DUMMY).split('$');
    if (kind !== 'scrypt' || !n || !r || !p || !salt || !key) return false;
    const expected = Buffer.from(key, 'base64url');
    const got = await scrypt(password.normalize('NFC'), Buffer.from(salt, 'base64url'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: MAXMEM });
    return timingSafeEqual(got, expected) && stored !== null;
}

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('base64url');

export const COOKIE = 'cn2_session';

export function readCookie(header: string | undefined, name: string): string | null {
    for (const part of (header ?? '').split(';')) {
        const i = part.indexOf('=');
        if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
    }
    return null;
}

export function sessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
    return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

/** Failed sign-ins per name and address: after LIMIT failures in WINDOW, refuse until the window passes. */
export class SignInLimiter {
    private failures = new Map<string, number[]>();
    static LIMIT = 10;
    static WINDOW_MS = 15 * 60_000;
    blocked(key: string, now: number): boolean {
        const recent = (this.failures.get(key) ?? []).filter(t => now - t < SignInLimiter.WINDOW_MS);
        this.failures.set(key, recent);
        return recent.length >= SignInLimiter.LIMIT;
    }
    fail(key: string, now: number) { this.failures.set(key, [...(this.failures.get(key) ?? []), now]); }
    clear(key: string) { this.failures.delete(key); }
}
