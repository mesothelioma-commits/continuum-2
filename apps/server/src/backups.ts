// Backups of the whole installation: checked copies of the database in <data>/backups. Those made before an upgrade
// (main.ts) are listed too. Putting one back is done with the server stopped (docs/DEPLOYMENT.md).
import { existsSync, readdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Backup } from '@cn2/contracts';

export type Backups = Readonly<{ list(): Backup[]; make(now: Date): Backup }>;
export function fileBackups(dir: string, copy: (file: string) => void): Backups {
    const about = (name: string): Backup => { const s = statSync(join(dir, name)); return { name, bytes: s.size, at: s.mtime.toISOString() }; };
    return {
        list: () => (existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.sqlite')).map(about).sort((a, b) => b.at.localeCompare(a.at)) : []),
        make(now) {
            const name = `manual-${now.toISOString().replace(/[:.]/g, '-')}.sqlite`;
            copy(join(dir, `${name}.part`)); // it is not a backup until it is whole and checked
            renameSync(join(dir, `${name}.part`), join(dir, name));
            return about(name);
        },
    };
}
