import { defineConfig } from 'vite';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import react from '@vitejs/plugin-react';

export default defineConfig({ plugins: [react(), {
    name: 'precompress-public-svg',
    writeBundle({ dir }) {
        if (!dir) return;
        for (const name of readdirSync(dir).filter(n => n.endsWith('.svg'))) {
            const path = join(dir, name), svg = readFileSync(path);
            writeFileSync(path + '.gz', gzipSync(svg));
            writeFileSync(path + '.br', brotliCompressSync(svg));
        }
    },
}], build: { outDir: 'dist', emptyOutDir: true }, server: { fs: { deny: ['.env','.env.*','*.{crt,pem}','**/.git/**','**/scratch/**','**/private-campaigns/**','**/.codex-attachments/**'] }, proxy: { '/api': 'http://127.0.0.1:5280' } } });
