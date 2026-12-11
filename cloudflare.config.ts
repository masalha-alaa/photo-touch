import { bindings, defineConfig } from 'cf/config';

export default defineConfig(({ mode }) => ({
  worker: {
    name: 'photo-touch',
    entrypoint: './scripts/worker.js',
    compatibilityDate: '2026-12-11',
    compatibilityFlags: ['nodejs_compat', 'fetch_redirect_error'],
    workersDev: mode === 'protected',
    previewUrls: false,
    assets: { runWorkerFirst: ['/api/ai/*'] },
    env: { AI: bindings.ai() },
    unsafe: { metadata: { keep_bindings: ['secret_text', 'plain_text'] } },
    observability: { enabled: true, traces: { enabled: true } },
  },
}));
