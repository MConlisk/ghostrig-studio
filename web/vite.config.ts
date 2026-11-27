import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The production build lands in the ASP.NET host's wwwroot so one process
// serves both the API and the IDE.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    // The option ROMs live in `content/` at the repository root. The boot screen
    // compiles the same files the headless harness does, so dev has to serve the
    // parent directory; the build inlines them.
    fs: { allow: ['..'] },
    proxy: { '/api': 'http://127.0.0.1:3000' }
  },
  build: {
    outDir: '../src/GhostRig.Server/wwwroot',
    emptyOutDir: true
  }
});
