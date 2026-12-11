import { copyFile, mkdir } from 'node:fs/promises';

const publicDir = new URL('../.worker-public/', import.meta.url);
const modelDir = new URL('models/', publicDir);
const runtimeDir = new URL('vendor/onnx/', publicDir);
const runtimeSource = new URL('../node_modules/onnxruntime-web/dist/', import.meta.url);
const runtimeFiles = ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];

await Promise.all([mkdir(modelDir, { recursive: true }), mkdir(runtimeDir, { recursive: true })]);
await Promise.all([
  copyFile(new URL('../models/animeganv2.onnx', import.meta.url), new URL('animeganv2.onnx', modelDir)),
  ...runtimeFiles.map((name) => copyFile(new URL(name, runtimeSource), new URL(name, runtimeDir))),
]);
