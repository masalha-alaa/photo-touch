import { errorResponse, json } from './ai-http.js';

const freeAllowance = 10_000;
const usageQuery = `query DailyWorkersAiUsage($account: String!, $day: Date!) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      aiInferenceAdaptiveGroups(limit: 1, filter: { date: $day }) {
        sum { totalNeurons }
      }
    }
  }
}`;

export function nextCloudflareReset(now = new Date()) {
  const reset = new Date(now);
  reset.setUTCHours(24, 0, 0, 0);
  return reset.toISOString();
}

export async function cloudflareBudget(request, env) {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const resetsAt = nextCloudflareReset(now);
  const account = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = env.CLOUDFLARE_ANALYTICS_TOKEN?.trim();
  if (/^[a-f0-9]{32}$/i.test(account ?? '') && token) {
    try {
      const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: usageQuery, variables: { account, day } }),
        redirect: 'error',
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(5_000)]),
      });
      const payload = await response.json();
      const accounts = payload.data?.viewer?.accounts;
      const groups = accounts?.[0]?.aiInferenceAdaptiveGroups;
      if (response.ok && !payload.errors?.length && accounts?.length === 1 && Array.isArray(groups)) {
        const used = groups.length ? groups[0]?.sum?.totalNeurons : 0;
        if (validUsage(used)) return budgetResponse(used, new Date(), resetsAt, 'analytics');
      }
    } catch {
      // A same-day reading can still be displayed when analytics is unreachable.
    }
  }

  const snapshot = env.CLOUDFLARE_BUDGET_SNAPSHOT;
  const checked = new Date(snapshot?.checkedAt);
  if (validUsage(snapshot?.used) && Number.isFinite(checked.getTime()) && checked <= now &&
      checked.toISOString().slice(0, 10) === day) {
    return budgetResponse(snapshot.used, checked, resetsAt, 'snapshot');
  }
  return token
    ? errorResponse(502, 'Cloudflare budget is temporarily unavailable.')
    : errorResponse(503, 'Cloudflare budget needs an Analytics Read token on this site.');
}

function validUsage(used) {
  return Number.isFinite(used) && used >= 0;
}

function budgetResponse(value, checked, resetsAt, source) {
  const used = Math.ceil(value);
  return json(200, {
    allowance: freeAllowance,
    used,
    remaining: Math.max(0, freeAllowance - used),
    checkedAt: checked.toISOString(),
    resetsAt,
    source,
  });
}
