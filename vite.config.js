import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: '.worker-public',
  plugins: [cloudflare()],
  worker: {
    format: 'es',
    rolldownOptions: { external: ['/vendor/onnx/ort.wasm.min.mjs'] },
  },
});
