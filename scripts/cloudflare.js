const model = '@cf/black-forest-labs/flux-2-klein-4b';
const bodyLimit = 1_000_000;
const resultLimit = 12_000_000;

export function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

function credentials() {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  return /^[a-f0-9]{32}$/i.test(account ?? '') && token && !/\s/.test(token) ? { account, token } : null;
}

export function cloudflareConfigured() {
  return Boolean(credentials());
}

async function readBody(request) {
  let length = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > bodyLimit) {
      request.resume();
      return null;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

function validSize(n) {
  return Number.isInteger(n) && n >= 256 && n <= 1024 && n % 16 === 0;
}

function decodeBase64(value, limit) {
  if (typeof value !== 'string' || !value.length || value.length > limit ||
      value.length % 4 !== 0 || !/^[a-z0-9+/]+={0,2}$/i.test(value)) return null;
  return Buffer.from(value, 'base64');
}

function imageType(bytes) {
  if (!bytes) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function generateCloudflare(request, response) {
  const configuration = credentials();
  if (!configuration) {
    sendJson(response, 503, { error: 'Set your Cloudflare account ID and API token in .env.local, then restart PhotoTouch.' });
    return;
  }
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    sendJson(response, 415, { error: 'Expected a JSON image request.' });
    return;
  }
  if (Number(request.headers['content-length']) > bodyLimit) {
    request.resume();
    sendJson(response, 413, { error: 'The reference photo is too large.' });
    return;
  }

  const input = await readBody(request);
  const prompt = typeof input?.prompt === 'string' ? input.prompt.trim() : '';
  const image = decodeBase64(input?.image, bodyLimit);
  const face = input?.face === undefined ? undefined : decodeBase64(input.face, bodyLimit);
  if (!prompt || prompt.length > 1600 || !validSize(input?.width) || !validSize(input?.height) ||
      imageType(image) !== 'image/jpeg' || (face !== undefined && imageType(face) !== 'image/jpeg')) {
    sendJson(response, 400, { error: 'Choose a valid photo and style prompt.' });
    return;
  }

  const form = new FormData();
  form.append('prompt', prompt);
  form.append('width', String(input.width));
  form.append('height', String(input.height));
  form.append('input_image_0', new Blob([image], { type: 'image/jpeg' }), 'photo.jpg');
  if (face) form.append('input_image_1', new Blob([face], { type: 'image/jpeg' }), 'face.jpg');
  const controller = new AbortController();
  response.once('close', () => controller.abort());
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)]);

  try {
    const upstream = await fetch('https://api.cloudflare.com/client/v4/accounts/' + configuration.account + '/ai/run/' + model, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + configuration.token },
      body: form,
      signal,
      redirect: 'error',
    });
    const payload = await upstream.json().catch(() => null);
    const errors = Array.isArray(payload?.errors) ? payload.errors : [];
    if (upstream.status === 429 || errors.some((error) => /quota|neurons|rate limit/i.test(error?.message ?? ''))) {
      sendJson(response, 429, { error: 'Cloudflare usage limit reached. Try again after your limit resets.' });
      return;
    }
    if ([401, 403].includes(upstream.status)) {
      sendJson(response, 502, { error: 'Cloudflare rejected the credentials. Check your account ID and Workers AI token permissions.' });
      return;
    }
    const result = upstream.ok && payload?.success !== false ? decodeBase64(payload?.result?.image, resultLimit) : null;
    const type = imageType(result);
    if (!type) {
      const message = upstream.status === 400
        ? 'Cloudflare rejected this image or prompt. Try a different photo or style.'
        : 'Cloudflare could not return an image. Try again.';
      sendJson(response, 502, { error: message });
      return;
    }
    response.writeHead(200, { 'Content-Type': type, 'Content-Length': result.length, 'Cache-Control': 'no-store' });
    response.end(result);
  } catch {
    if (!controller.signal.aborted) sendJson(response, 502, { error: 'Could not reach Cloudflare. Try again.' });
  }
}
