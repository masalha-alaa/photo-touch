import { decodeBase64, readEditRequest, resultLimit, sendImage, sendJson } from './ai-http.js';

const models = new Map([
  ['flux-2-klein-4b', { id: '@cf/black-forest-labs/flux-2-klein-4b' }],
  ['flux-2-klein-9b', { id: '@cf/black-forest-labs/flux-2-klein-9b' }],
  ['flux-2-dev', { id: '@cf/black-forest-labs/flux-2-dev', steps: 25 }],
]);

function credentials() {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  return /^[a-f0-9]{32}$/i.test(account ?? '') && token && !/\s/.test(token) ? { account, token } : null;
}

export function cloudflareConfigured() {
  return Boolean(credentials());
}

export async function generateCloudflare(request, response) {
  const configuration = credentials();
  if (!configuration) {
    sendJson(response, 503, { error: 'Set your Cloudflare account ID and API token in .env.local, then restart PhotoTouch.' });
    return;
  }
  const input = await readEditRequest(request, response);
  if (!input) return;
  const model = models.get(input.model ?? 'flux-2-klein-4b');
  if (!model) {
    sendJson(response, 400, { error: 'Choose a Cloudflare FLUX.2 model.' });
    return;
  }

  const form = new FormData();
  form.append('prompt', input.prompt);
  form.append('width', String(input.width));
  form.append('height', String(input.height));
  if (model.steps) form.append('steps', String(model.steps));
  form.append('input_image_0', new Blob([input.image], { type: 'image/jpeg' }), 'photo.jpg');
  const controller = new AbortController();
  response.once('close', () => controller.abort());
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(model.steps ? 180_000 : 90_000)]);

  try {
    const upstream = await fetch('https://api.cloudflare.com/client/v4/accounts/' + configuration.account + '/ai/run/' + model.id, {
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
    if (!sendImage(response, result)) {
      const message = upstream.status === 400
        ? 'Cloudflare rejected this image or prompt. Try a different photo or style.'
        : 'Cloudflare could not return an image. Try again.';
      sendJson(response, 502, { error: message });
    }
  } catch {
    if (!controller.signal.aborted) sendJson(response, 502, { error: 'Could not reach Cloudflare. Try again.' });
  }
}
