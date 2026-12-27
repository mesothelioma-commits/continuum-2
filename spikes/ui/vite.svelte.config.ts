import { defineConfig } from 'vite';
import { svelte, vitePreprocess } from '@sveltejs/vite-plugin-svelte';
export default defineConfig({ root: 'svelte', base: '/svelte/', plugins: [svelte({ preprocess: vitePreprocess() })], build: { outDir: '../dist/svelte', emptyOutDir: true } });
