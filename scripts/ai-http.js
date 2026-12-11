import { Buffer } from 'node:buffer';

const bodyLimit = 1_500_000;
export const resultLimit = 12_000_000;

export function json(status, value) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function errorResponse(status, error) {
  return json(status, { error });
}

export function decodeBase64(value, limit) {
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

export function imageResponse(bytes) {
  const type = imageType(bytes);
  if (!type) return null;
  return new Response(bytes, {
    headers: { 'Content-Type': type, 'Content-Length': bytes.length, 'Cache-Control': 'no-store' },
  });
}

function validSize(value) {
  return Number.isInteger(value) && value >= 256 && value <= 1024 && value % 16 === 0;
}

export async function readEditRequest(request) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return errorResponse(415, 'Expected a JSON image request.');
  }
  if (Number(request.headers.get('content-length')) > bodyLimit) {
    return errorResponse(413, 'The reference photo is too large.');
  }

  const chunks = [];
  let length = 0;
  let input;
  try {
    if (!request.body) return errorResponse(400, 'Could not read the photo request.');
    for await (const chunk of request.body) {
      length += chunk.length;
      if (length > bodyLimit) return errorResponse(413, 'The reference photo is too large.');
      chunks.push(chunk);
    }
    input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return errorResponse(400, 'Could not read the photo request.');
  }
  const prompt = typeof input?.prompt === 'string' ? input.prompt.trim() : '';
  const image = decodeBase64(input?.image, bodyLimit);
  if (!prompt || prompt.length > 1200 || !validSize(input?.width) || !validSize(input?.height) || imageType(image) !== 'image/jpeg') {
    return errorResponse(400, 'Choose a valid photo and a style prompt up to 1,200 characters.');
  }
  return { image, prompt, width: input.width, height: input.height, model: input.model };
}
