import { randomUUID } from 'node:crypto';
import { readEditRequest, resultLimit, sendImage, sendJson } from './ai-http.js';

const space = new URL('https://qwen-qwen-image-edit-2511.hf.space');

function spaceToken() {
  const token = process.env.HF_TOKEN?.trim();
  return /^hf_[a-z0-9_-]+$/i.test(token ?? '') ? token : null;
}

export function qwenConfigured() {
  return Boolean(spaceToken());
}

class QwenError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function quotaError() {
  return new QwenError(429, 'The Hugging Face ZeroGPU quota was reached. Try again after it resets.');
}

async function spaceRequest(path, token, signal, options = {}) {
  const response = await fetch(new URL(path, space), {
    ...options,
    // Hugging Face consumes this header at its proxy to apply the caller's ZeroGPU quota.
    headers: { ...options.headers, 'X-HF-Authorization': 'Bearer ' + token },
    redirect: 'error',
    signal,
  });
  if (response.status === 429) throw quotaError();
  if ([401, 403].includes(response.status)) {
    throw new QwenError(502, 'Hugging Face refused the request. Check that HF_TOKEN is a valid read token for your account.');
  }
  if (!response.ok) {
    throw new QwenError(502, 'The Qwen demo is unavailable or could not accept the photo. Try again later.');
  }
  return response;
}

function generationError(providerError) {
  const message = typeof providerError === 'string' ? providerError : '';
  if (/requested GPU duration.*maximum allowed/i.test(message)) {
    const duration = /requested GPU duration \((\d+)s\)/i.exec(message)?.[1];
    const requested = duration ? `${duration} GPU seconds` : 'more GPU time';
    return new QwenError(422, `This Qwen demo requests ${requested}, exceeding your Hugging Face ZeroGPU limit per edit.`);
  }
  if (/quota|rate.limit|gpu.time|gpu budget/i.test(message)) return quotaError();
  return new QwenError(502, 'The Qwen demo ended the edit early. Try again later.');
}

async function readResult(stream, jobId) {
  let pending = '';
  for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
    pending += chunk;
    let separator;
    while ((separator = /\r?\n\r?\n/.exec(pending))) {
      const lines = pending.slice(0, separator.index).split(/\r?\n/);
      pending = pending.slice(separator.index + separator[0].length);
      const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
      if (!data) continue;
      const message = JSON.parse(data);
      if (message.event_id && message.event_id !== jobId) continue;
      if (message.msg === 'process_completed') {
        if (message.success) return message.output?.data;
        throw generationError(message.output?.error);
      }
      if (message.msg === 'queue_full') {
        throw new QwenError(503, 'The Qwen demo queue is full. Try again later.');
      }
      if (message.msg === 'unexpected_error') {
        throw generationError(message.message);
      }
    }
    if (pending.length > 128_000) throw new Error('Invalid Qwen response');
  }
  throw new Error('Qwen closed the result stream');
}

async function downloadArtwork(result, token, signal) {
  const url = new URL(result?.[0]?.[0]?.image?.url ?? '', space);
  if (url.origin !== space.origin ||
      !['/gradio_api/file=', '/file='].some((prefix) => url.pathname.startsWith(prefix))) {
    throw new Error('Missing or invalid Qwen image URL');
  }

  const response = await spaceRequest(url, token, signal);
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > resultLimit) throw new Error('The Qwen output was too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

export async function generateQwen(request, response) {
  const token = spaceToken();
  if (!token) {
    sendJson(response, 503, { error: 'Add HF_TOKEN to .env.local and restart PhotoTouch to use the Qwen demo.' });
    return;
  }
  const input = await readEditRequest(request, response);
  if (!input) return;
  const controller = new AbortController();
  response.once('close', () => controller.abort());
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(240_000)]);
  try {
    const config = await (await spaceRequest('/config', token, signal)).json();
    const fnIndex = config.dependencies?.find((dependency) => dependency.api_name === 'infer')?.id;
    if (!Number.isSafeInteger(fnIndex) || fnIndex < 0) throw new Error('Qwen inference endpoint is unavailable');
    const upload = new FormData();
    upload.append('files', new Blob([input.image], { type: 'image/jpeg' }), 'photo.jpg');
    const uploaded = await spaceRequest('/gradio_api/upload', token, signal, { method: 'POST', body: upload });
    const [path] = await uploaded.json();
    if (typeof path !== 'string' || !path.startsWith('/') || path.length > 4096) throw new Error('Qwen rejected the upload');
    const gallery = [{ image: { path, orig_name: 'photo.jpg', mime_type: 'image/jpeg', meta: { _type: 'gradio.FileData' } }, caption: null }];
    const session = randomUUID();
    const queued = await spaceRequest('/gradio_api/queue/join', token, signal, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // The last argument disables the demo's external prompt-rewriting service.
      body: JSON.stringify({
        session_hash: session,
        fn_index: fnIndex,
        data: [gallery, input.prompt, 0, true, 4, 28, input.height, input.width, false],
      }),
    });
    const { event_id: eventId } = await queued.json();
    if (typeof eventId !== 'string' || !/^[a-z0-9_-]{1,100}$/i.test(eventId)) throw new Error('Qwen returned an invalid queue ID');
    const progress = await spaceRequest('/gradio_api/queue/data?session_hash=' + session, token, signal);
    const result = await readResult(progress.body, eventId);
    const image = await downloadArtwork(result, token, signal);
    if (!sendImage(response, image)) throw new Error('Qwen returned an invalid image');
  } catch (error) {
    if (controller.signal.aborted) return;
    if (error instanceof QwenError) {
      sendJson(response, error.status, { error: error.message });
    } else if (signal.aborted) {
      sendJson(response, 504, { error: 'The Qwen demo took too long. Try again later.' });
    } else {
      sendJson(response, 502, { error: 'Could not get an image from the Qwen demo. Try again later.' });
    }
  }
}
