const worker = new Worker(new URL('./render-worker.js', import.meta.url), { type: 'module' });
const requests = new Map();
let nextId = 0;
let workerError;

worker.addEventListener('message', ({ data: { id, image, error } }) => {
  const request = requests.get(id);
  if (!request) return;
  requests.delete(id);
  if (error) request.reject(new Error(error));
  else request.resolve(image);
});

worker.addEventListener('error', (event) => {
  workerError = new Error(event.message || 'Filter worker failed');
  for (const request of requests.values()) request.reject(workerError);
  requests.clear();
});

// The editor depends on this asynchronous interface. A future renderer can
// accept the same ImageData and effect metadata and return a new ImageData.
export const renderer = {
  render(source, { effect, strength }) {
    if (!effect.engine || strength === 0) return Promise.resolve(source);
    if (workerError) return Promise.reject(workerError);
    const id = nextId++;
    return new Promise((resolve, reject) => {
      requests.set(id, { resolve, reject });
      try {
        worker.postMessage({ id, source, effect, strength });
      } catch (error) {
        requests.delete(id);
        reject(error);
      }
    });
  },
};
