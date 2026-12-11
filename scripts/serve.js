import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { loadEnvFile } from 'node:process';
import { sendJson } from './ai-http.js';
import { cloudflareConfigured, generateCloudflare } from './cloudflare.js';
import { qwenConfigured, generateQwen } from './qwen.js';

try {
  loadEnvFile(new URL('../.env.local', import.meta.url));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

const runtime = new URL('../node_modules/onnxruntime-web/dist/', import.meta.url);
const model = new URL('../models/animeganv2.onnx', import.meta.url);
const runtimeFiles = new Set(['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']);
const editRoutes = new Map([
  ['/api/ai/cloudflare', generateCloudflare],
  ['/api/ai/qwen', generateQwen],
]);

function assetFor(pathname) {
  if (pathname === '/models/animeganv2.onnx') return model;
  if (pathname.startsWith('/vendor/onnx/')) {
    const filename = pathname.slice('/vendor/onnx/'.length);
    return runtimeFiles.has(filename) ? new URL(filename, runtime) : null;
  }
  if (pathname === '/' || pathname === '/index.html') return new URL('../index.html', import.meta.url);
  if (/^\/(?:src|assets)\/[a-z0-9.-]+$/i.test(pathname)) return new URL('..' + pathname, import.meta.url);
  return null;
}

async function fileInfo(file) {
  const info = await stat(file).catch(() => null);
  return info?.isFile() ? info : null;
}

const port = Number(process.env.PORT ?? 4173);
const server = createServer(async (request, response) => {
  let pathname;
  try {
    ({ pathname } = new URL(request.url ?? '/', 'http://localhost'));
  } catch {
    response.writeHead(400).end();
    return;
  }
  if (pathname.startsWith('/api/ai/')) {
    const host = request.headers.host;
    const localPort = request.socket.localPort;
    if (host !== '127.0.0.1:' + localPort && host !== 'localhost:' + localPort) {
      sendJson(response, 403, { error: 'Open PhotoTouch through its local URL.' });
      return;
    }
    if (pathname === '/api/ai/status' && request.method === 'GET') {
      const [weights, wasm] = await Promise.all([fileInfo(model), fileInfo(new URL('ort-wasm-simd-threaded.wasm', runtime))]);
      sendJson(response, 200, { anime: Boolean(weights && wasm), cloudflare: cloudflareConfigured(), qwen: qwenConfigured() });
      return;
    }
    const generate = editRoutes.get(pathname);
    if (generate && request.method === 'POST') {
      if (request.headers.origin !== 'http://' + host) {
        sendJson(response, 403, { error: 'Open PhotoTouch through its local URL.' });
        return;
      }
      try {
        await generate(request, response);
      } catch {
        if (!response.destroyed) sendJson(response, 400, { error: 'Could not read the photo request.' });
      }
      return;
    }
    sendJson(response, 404, { error: 'AI endpoint not found.' });
    return;
  }

  const file = assetFor(pathname);
  const mime = file && types[extname(file.pathname)];
  if (!mime || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  const info = await fileInfo(file);
  if (!info) {
    response.writeHead(404).end();
    return;
  }
  const cache = pathname.startsWith('/vendor/onnx/') || pathname === '/models/animeganv2.onnx' ? 'private, max-age=3600' : 'no-store';
  response.writeHead(200, { 'Content-Type': mime, 'Content-Length': info.size, 'Cache-Control': cache });
  if (request.method === 'HEAD') response.end();
  else createReadStream(file).on('error', () => response.destroy()).pipe(response);
});

server.listen(port, '127.0.0.1', () => {
  console.log('PhotoTouch is running at http://127.0.0.1:' + server.address().port);
});
