import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { loadEnvFile } from 'node:process';
import { Readable } from 'node:stream';
import { errorResponse } from './ai-http.js';
import { routeAi } from './ai-routes.js';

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

async function animeAvailable() {
  const [weights, wasm] = await Promise.all([fileInfo(model), fileInfo(new URL('ort-wasm-simd-threaded.wasm', runtime))]);
  return Boolean(weights && wasm);
}

async function serveAi(request, host, signal) {
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : request;
  const webRequest = new Request('http://' + host + request.url, {
    method: request.method,
    headers: request.headers,
    body,
    duplex: 'half',
    signal,
  });
  return routeAi(webRequest, process.env, { animeAvailable });
}

function writeResponse(response, result) {
  if (response.destroyed) return;
  response.writeHead(result.status, Object.fromEntries(result.headers));
  if (result.body) Readable.fromWeb(result.body).on('error', () => response.destroy()).pipe(response);
  else response.end();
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
      writeResponse(response, errorResponse(403, 'Open PhotoTouch through its local URL.'));
      return;
    }
    const controller = new AbortController();
    response.once('close', () => controller.abort());
    const result = await serveAi(request, host, controller.signal)
      .catch(() => errorResponse(400, 'Could not read the photo request.'));
    writeResponse(response, result);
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
