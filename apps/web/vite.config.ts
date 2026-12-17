import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const proxy = { '/api': 'http://127.0.0.1:3000' };

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_');
  const sampleScreens = env.VITE_SAMPLE_SCREENS === 'true';
  const sampleDashboard = env.VITE_DASHBOARD_MOCK === 'true';

  return {
    // The router plugin must come before the React one.
    plugins: [
      tanstackRouter({
        target: 'react',
        autoCodeSplitting: true,
        quoteStyle: 'single',
        semicolons: true,
      }),
      react(),
      tailwindcss(),
    ],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    // The build turns the switch of the sample screens (src/app/features.ts) into a literal: with
    // it off, the code and the sample data of Backups and Log do not reach the bundle at all.
    define:
      command === 'build'
        ? {
            'import.meta.env.VITE_SAMPLE_SCREENS': JSON.stringify(String(sampleScreens)),
            // The build shows the real server unless it is asked, on purpose, for the sample.
            'import.meta.env.VITE_DASHBOARD_MOCK': JSON.stringify(String(sampleDashboard)),
          }
        : {},
    // The manifest tells the bundle budget test (test/bundle-size.test.ts) which files `/` loads.
    build: { manifest: true },
    server: { port: 5173, strictPort: true, proxy },
    preview: { port: 4173, strictPort: true, proxy },
  };
});
