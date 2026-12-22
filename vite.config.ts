import path from 'node:path';
import { defineConfig } from 'vite';
import { adminAssetsPath } from './utils/sandboxAccess';
import { learnerAnalyticsAssets } from './utils/learnerAnalytics';

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        chunkFileNames: chunk => {
          const module = chunk.facadeModuleId;
          if (module?.endsWith('/components/Settings.tsx')) return `${adminAssetsPath.slice(1)}[name]-[hash].js`;
          if (module?.endsWith('/components/LearnerAnalyticsPage.tsx')) return `${learnerAnalyticsAssets.slice(1)}[name]-[hash].js`;
          return 'assets/[name]-[hash].js';
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
