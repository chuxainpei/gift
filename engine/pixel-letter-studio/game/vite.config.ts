import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
// base './' => every URL in the build is relative, so dist works at "/" and under any sub-path.
// STAGE_DIR (assets + data produced by the pipeline) is copied verbatim into the output as the public dir.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  publicDir: process.env.STAGE_DIR || false,
  build: { outDir: process.env.OUT_DIR || 'dist-tmp', emptyOutDir: true, assetsDir: 'app', chunkSizeWarningLimit: 2000, sourcemap: false },
});
