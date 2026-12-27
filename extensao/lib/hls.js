import { fetchText } from './net.js';

export const DRM_MESSAGE = 'Este vídeo é criptografado/protegido (DRM). A extensão não baixa conteúdo protegido.';
export const LIVE_MESSAGE = 'Transmissões ao vivo não são suportadas.';

function attrs(line) {
  const out = {};
  for (const m of line.slice(line.indexOf(':') + 1).matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) out[m[1]] = m[2].replace(/^"|"$/g, '');
  return out;
}

export function parseHls(text, base) {
  if (!text.startsWith('#EXTM3U')) throw new Error('Lista de reprodução inválida.');
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const abs = u => new URL(u, base).href;
  if (lines.some(l => l.startsWith('#EXT-X-STREAM-INF'))) {
    const audios = lines.filter(l => l.startsWith('#EXT-X-MEDIA:')).map(attrs).filter(a => a.TYPE === 'AUDIO' && a.URI);
    const variants = [];
    lines.forEach((l, i) => {
      if (!l.startsWith('#EXT-X-STREAM-INF')) return;
      const a = attrs(l);
      const uri = lines.slice(i + 1).find(x => !x.startsWith('#'));
      const group = audios.filter(x => x['GROUP-ID'] === a.AUDIO);
      const audio = group.find(x => x.DEFAULT === 'YES') || group[0];
      variants.push({
        url: abs(uri),
        height: Number(a.RESOLUTION?.split('x')[1]) || 0,
        bitrate: Number(a['AVERAGE-BANDWIDTH'] || a.BANDWIDTH) || 0,
        audioUrl: audio ? abs(audio.URI) : null,
      });
    });
    return { master: true, variants, children: [...variants.map(v => v.url), ...audios.map(a => abs(a.URI))] };
  }

  const parts = [];
  let duration = 0, range = null, mapKey = '', nextOffset = 0, fmp4 = false;
  const byteRange = spec => {
    const [len, off] = spec.split('@').map(Number);
    const start = off ?? nextOffset;
    nextOffset = start + len;
    return [start, start + len - 1];
  };
  for (const l of lines) {
    if (l.startsWith('#EXT-X-KEY') || l.startsWith('#EXT-X-SESSION-KEY')) {
      if (attrs(l).METHOD !== 'NONE') throw new Error(DRM_MESSAGE);
    } else if (l.startsWith('#EXT-X-MAP')) {
      const a = attrs(l);
      const r = a.BYTERANGE ? byteRange(a.BYTERANGE) : null;
      const key = a.URI + (a.BYTERANGE || '');
      if (key !== mapKey) parts.push({ url: abs(a.URI), range: r });
      mapKey = key; fmp4 = true;
    } else if (l.startsWith('#EXTINF:')) duration += parseFloat(l.slice(8)) || 0;
    else if (l.startsWith('#EXT-X-BYTERANGE:')) range = byteRange(l.split(':')[1]);
    else if (!l.startsWith('#')) { parts.push({ url: abs(l), range }); range = null; }
  }
  return {
    master: false, parts, duration,
    live: !lines.includes('#EXT-X-ENDLIST'),
    ext: fmp4 ? 'mp4' : /\.aac(\?|$)/i.test(parts[0]?.url) ? 'aac' : 'ts',
  };
}

export const loadHls = async url => parseHls(await fetchText(url), url);
