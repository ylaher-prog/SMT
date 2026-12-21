import path from 'node:path';
import { defineConfig } from 'vite';
import { adminAssetsPath } from './utils/sandboxAccess';

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        chunkFileNames: chunk => chunk.facadeModuleId?.endsWith('/components/Settings.tsx')
          ? `${adminAssetsPath.slice(1)}[name]-[hash].js`
          : 'assets/[name]-[hash].js',
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
