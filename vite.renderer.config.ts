import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import { resolve } from 'node:path';

// Builds renderer/index.ts into a single self-contained IIFE
// (dist-renderer/pear-renderer.js) that the Tauri init-script injects into the
// YT Music page. Mirrors the renderer half of the Electron build.
export default defineConfig({
  plugins: [solid()],
  resolve: {
    alias: {
      // Compat aliases so the copied synced-lyrics tree resolves verbatim.
      '@/utils/wait-for-element': resolve(__dirname, 'renderer/runtime/wait-for-element.ts'),
      '@/utils': resolve(__dirname, 'renderer/compat/utils-shim.ts'),
      '@/i18n': resolve(__dirname, 'renderer/runtime/i18n.ts'),
      '@/providers/song-info-front': resolve(__dirname, 'renderer/runtime/song-info.ts'),
      '@/providers/song-info': resolve(__dirname, 'renderer/runtime/song-info.ts'),
      '@/solit': resolve(__dirname, 'renderer/compat/solit.tsx'),
      '@/types': resolve(__dirname, 'renderer/compat/types'),
      '@/plugins/synced-lyrics/types': resolve(__dirname, 'renderer/plugins/synced-lyrics/types.ts'),
    },
  },
  build: {
    outDir: 'dist-renderer',
    emptyOutDir: true,
    lib: {
      entry: resolve(__dirname, 'renderer/index.ts'),
      formats: ['iife'],
      name: 'PearRenderer',
      fileName: () => 'pear-renderer.js',
    },
    rollupOptions: {
      // Everything bundled inline; no externals (runs in the YT Music page).
      output: { inlineDynamicImports: true },
    },
    minify: false,
    cssCodeSplit: false,
  },
});
