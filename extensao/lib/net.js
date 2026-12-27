export async function fetchOk(url, range) {
  const headers = range ? { Range: `bytes=${range[0]}-${range[1]}` } : {};
  const res = await fetch(url, { credentials: 'include', headers });
  if (!res.ok) throw new Error(`O site recusou o download (HTTP ${res.status}). Recarregue a página do vídeo e tente de novo.`);
  return res;
}

export const fetchText = async url => (await fetchOk(url)).text();

export const MAX_BYTES = 1.5 * 1024 ** 3;
const tooBig = () => new Error('Vídeo grande demais para processar no navegador (mais de 1,5 GB). Escolha uma qualidade menor.');

// Baixa uma lista de pedaços [{url, range}] e devolve um único Uint8Array.
export async function fetchParts(parts, onProgress) {
  const chunks = new Array(parts.length);
  let next = 0, done = 0, total = 0;
  async function worker() {
    while (next < parts.length) {
      const i = next++;
      const { url, range } = parts[i];
      const res = await fetchOk(url, range);
      if (range && res.status !== 206) throw new Error('O servidor não aceitou o download em partes.');
      const expected = Number(res.headers.get('content-length')) || 0;
      const reader = res.body.getReader();
      const pieces = [];
      let got = 0;
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        pieces.push(value); got += value.length; total += value.length;
        if (total > MAX_BYTES) throw tooBig();
        if (parts.length === 1 && expected) onProgress?.(got / expected);
      }
      chunks[i] = new Uint8Array(await new Blob(pieces).arrayBuffer());
      onProgress?.(++done / parts.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, parts.length) }, worker));
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.length; }
  return out;
}
