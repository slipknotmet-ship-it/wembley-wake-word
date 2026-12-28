import { defineConfig } from 'vite';

export default defineConfig({
  // Capacitor serves the bundle from the filesystem, so every asset URL has
  // to be relative rather than rooted at "/".
  base: './',
  server: { host: '0.0.0.0', port: 5173 },
  build: {
    outDir: 'dist',
    // Safari 15 is the oldest with WebGL2: an iPhone 6s or 7 stops there.
    target: ['es2022', 'safari15', 'chrome90'],
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});
