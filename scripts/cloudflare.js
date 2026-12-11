import { decodeBase64, errorResponse, imageResponse, json, readEditRequest, resultLimit } from './ai-http.js';
import { nextCloudflareReset } from './cloudflare-budget.js';

const models = new Map([
  ['flux-2-klein-4b', { id: '@cf/black-forest-labs/flux-2-klein-4b' }],
  ['flux-2-klein-9b', { id: '@cf/black-forest-labs/flux-2-klein-9b' }],
  ['flux-2-dev', { id: '@cf/black-forest-labs/flux-2-dev', steps: 25 }],
]);

function credentials(env) {
  const account = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = env.CLOUDFLARE_API_TOKEN?.trim();
  return /^[a-f0-9]{32}$/i.test(account ?? '') && token && !/\s/.test(token) ? { account, token } : null;
}

export function cloudflareConfigured(env) {
  return Boolean(env.AI || credentials(env));
}

export async function generateCloudflare(request, env) {
  const binding = env.AI;
  const configuration = binding ? null : credentials(env);
  if (!binding && !configuration) {
    return errorResponse(503, 'Set your Cloudflare account ID and API token in .env.local, then restart PhotoTouch.');
  }
  const input = await readEditRequest(request);
  if (input instanceof Response) return input;
  const model = models.get(input.model ?? 'flux-2-klein-4b');
  if (!model) {
    return errorResponse(400, 'Choose a Cloudflare FLUX.2 model.');
  }

  const form = new FormData();
  form.append('prompt', input.prompt);
  form.append('width', String(input.width));
  form.append('height', String(input.height));
  if (model.steps) form.append('steps', String(model.steps));
  form.append('input_image_0', new Blob([input.image], { type: 'image/jpeg' }), 'photo.jpg');
  try {
    if (binding) {
      const multipart = new Response(form);
      const result = await binding.run(model.id, {
        multipart: { body: multipart.body, contentType: multipart.headers.get('content-type') },
      });
      return fluxImage(result);
    }
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(model.steps ? 180_000 : 90_000)]);
    const upstream = await fetch('https://api.cloudflare.com/client/v4/accounts/' + configuration.account + '/ai/run/' + model.id, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + configuration.token },
      body: form,
      signal,
      redirect: 'error',
    });
    const payload = await upstream.json().catch(() => null);
    const errors = Array.isArray(payload?.errors) ? payload.errors : [];
    const usageError = cloudflareUsageError(errors, upstream.status);
    if (usageError) return usageError;
    if ([401, 403].includes(upstream.status)) {
      return errorResponse(502, 'Cloudflare rejected the credentials. Check your account ID and Workers AI token permissions.');
    }
    if (upstream.status === 400) {
      return errorResponse(502, 'Cloudflare rejected this image or prompt. Try a different photo or style.');
    }
    return fluxImage(upstream.ok && payload?.success !== false ? payload?.result : null);
  } catch (error) {
    return cloudflareUsageError([error], error?.status) ??
      errorResponse(502, 'Could not reach Cloudflare. Try again.');
  }
}

function fluxImage(result) {
  return imageResponse(decodeBase64(result?.image, resultLimit)) ??
    errorResponse(502, 'Cloudflare could not return an image. Try again.');
}

function cloudflareUsageError(errors, status) {
  const details = errors.map((error) => `${error?.code ?? ''} ${error?.message ?? ''}`).join(' ');
  if (/\b3036\b|daily (?:free )?(?:allocation|quota|limit)|\b10,?000 neurons\b/i.test(details)) {
    return json(429, {
      error: 'Your account’s free Workers AI budget is exhausted.',
      resetsAt: nextCloudflareReset(),
    });
  }
  if (/\b3040\b|out of capacity|capacity temporarily exceeded/i.test(details)) {
    return errorResponse(429, 'Cloudflare is temporarily out of capacity for this model. Try again shortly.');
  }
  if (Number(status) === 429 || /rate limit|too many requests/i.test(details)) {
    return errorResponse(429, 'Cloudflare is limiting requests temporarily. Try again shortly.');
  }
  return null;
}
