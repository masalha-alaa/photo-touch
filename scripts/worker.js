import { routeAi } from './ai-routes.js';

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/api/ai/')) {
      return routeAi(request, env, { animeAvailable: () => true, hosted: true });
    }
    return new Response('Not found', { status: 404 });
  },
};
