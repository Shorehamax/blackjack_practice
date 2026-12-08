import { estimateOpeningEv } from './ev.js';

self.addEventListener('message', ({ data }) => {
  try {
    const result = estimateOpeningEv(data, { onProgress: result => self.postMessage(result) });
    self.postMessage(result);
  } catch {
    self.postMessage({ error: true });
  }
});
