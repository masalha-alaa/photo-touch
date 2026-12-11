const bodyLimit = 1_500_000;
export const resultLimit = 12_000_000;

export function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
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

export function sendImage(response, bytes) {
  const type = imageType(bytes);
  if (!type) return false;
  response.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length, 'Cache-Control': 'no-store' });
  response.end(bytes);
  return true;
}

function validSize(value) {
  return Number.isInteger(value) && value >= 256 && value <= 1024 && value % 16 === 0;
}

export async function readEditRequest(request, response) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    sendJson(response, 415, { error: 'Expected a JSON image request.' });
    return null;
  }
  if (Number(request.headers['content-length']) > bodyLimit) {
    request.resume();
    sendJson(response, 413, { error: 'The reference photo is too large.' });
    return null;
  }

  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > bodyLimit) {
      request.resume();
      sendJson(response, 413, { error: 'The reference photo is too large.' });
      return null;
    }
    chunks.push(chunk);
  }

  let input;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    sendJson(response, 400, { error: 'Could not read the photo request.' });
    return null;
  }
  const prompt = typeof input?.prompt === 'string' ? input.prompt.trim() : '';
  const image = decodeBase64(input?.image, bodyLimit);
  if (!prompt || prompt.length > 1200 || !validSize(input?.width) || !validSize(input?.height) || imageType(image) !== 'image/jpeg') {
    sendJson(response, 400, { error: 'Choose a valid photo and a style prompt up to 1,200 characters.' });
    return null;
  }
  return { image, prompt, width: input.width, height: input.height, model: input.model };
}
