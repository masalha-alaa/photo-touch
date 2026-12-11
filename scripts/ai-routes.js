import { errorResponse, json } from './ai-http.js';
import { cloudflareConfigured, generateCloudflare } from './cloudflare.js';
import { cloudflareBudget } from './cloudflare-budget.js';
import { qwenConfigured, generateQwen } from './qwen.js';

const editRoutes = new Map([
  ['/api/ai/cloudflare', generateCloudflare],
  ['/api/ai/qwen', generateQwen],
]);

export async function routeAi(request, env, { animeAvailable, hosted = false }) {
  const url = new URL(request.url);
  if (url.pathname === '/api/ai/cloudflare/budget' && request.method === 'GET') {
    return cloudflareBudget(request, env);
  }
  if (url.pathname === '/api/ai/status' && request.method === 'GET') {
    return json(200, {
      anime: await animeAvailable(),
      cloudflare: cloudflareConfigured(env),
      qwen: qwenConfigured(env),
      hosted,
    });
  }
  const generate = editRoutes.get(url.pathname);
  if (!generate || request.method !== 'POST') return errorResponse(404, 'AI endpoint not found.');
  if (request.headers.get('origin') !== url.origin) {
    return errorResponse(403, 'Open PhotoTouch through its own URL.');
  }
  return generate(request, env);
}
