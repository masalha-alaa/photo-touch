import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';

const revision = '724b5ce75185c2e838d30c9077dbb967ab034254';
const upstream = 'https://raw.githubusercontent.com/TachibanaYoshino/AnimeGANv2/' + revision + '/pb_and_onnx_model/Shinkai_53.onnx';
const blobHash = '70a35c7f46a76a0814a7db7bc14dc996620b03d1';
const directory = new URL('../models/', import.meta.url);
const target = new URL('animeganv2.onnx', directory);

function verified(bytes) {
  return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex') === blobHash;
}

const installed = await readFile(target).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
if (installed && verified(installed)) {
  console.log('AnimeGANv2 is ready.');
} else {
  const response = await fetch(upstream, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error('Could not download AnimeGANv2 (HTTP ' + response.status + ').');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!verified(bytes)) throw new Error('The AnimeGANv2 download failed its integrity check.');
  await mkdir(directory, { recursive: true });
  const temporary = new URL(randomUUID() + '.tmp', directory);
  try {
    await writeFile(temporary, bytes, { flag: 'wx' });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
  console.log('AnimeGANv2 is ready in models/animeganv2.onnx.');
}
