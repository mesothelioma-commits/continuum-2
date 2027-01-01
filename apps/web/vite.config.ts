import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import react from '@vitejs/plugin-react';

// Android can keep an install icon after the PNG at its URL has changed.
// Keep the manifest location and original files for clients with older manifests.
function versionInstallIcons(dir: string) {
    const path = join(dir, 'manifest.webmanifest');
    const manifest = JSON.parse(readFileSync(path, 'utf8')) as { icons: { src: string }[] };
    for (const icon of manifest.icons) {
        if (!/^\/[\w-]+\.png$/.test(icon.src)) throw new Error('Expected a local install PNG at the site root');
        const png = readFileSync(join(dir, icon.src));
        const digest = createHash('sha256').update(png).digest('hex').slice(0, 12);
        icon.src = icon.src.replace(/\.png$/, `.${digest}.png`);
        writeFileSync(join(dir, icon.src), png);
    }
    writeFileSync(path, JSON.stringify(manifest, null, 4) + '\n');
}

export default defineConfig({ plugins: [react(), {
    name: 'prepare-public-artwork',
    writeBundle({ dir }) {
        if (!dir) return;
        versionInstallIcons(dir);
        for (const name of readdirSync(dir).filter(n => n.endsWith('.svg'))) {
            const path = join(dir, name), svg = readFileSync(path);
            writeFileSync(path + '.gz', gzipSync(svg));
            writeFileSync(path + '.br', brotliCompressSync(svg));
        }
    },
}], build: { outDir: 'dist', emptyOutDir: true }, server: { fs: { deny: ['.env','.env.*','*.{crt,pem}','**/.git/**','**/scratch/**','**/private-campaigns/**','**/.codex-attachments/**'] }, proxy: { '/api': 'http://127.0.0.1:5280' } } });
