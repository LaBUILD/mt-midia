/* Transforma "o vídeo clicado" em fontes baixáveis: {name, duration, match, variants[]} */
import { loadHls, DRM_MESSAGE, LIVE_MESSAGE } from './hls.js';
import { loadDash } from './dash.js';
import { label, siteSources } from './sites.js';
import { youtubeSources } from './native.js';

const best = list => list.sort((a, b) => b.height - a.height || b.bitrate - a.bitrate);
export const tail = url => { const u = new URL(url); return decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || u.hostname); };
const extOf = url => (url.split(/[?#]/)[0].match(/\.(mp4|webm|m4v|mov|m4a|mp3|ogv)$/i)?.[1] || 'mp4').toLowerCase();

function probe(url) {
  return new Promise(resolve => {
    const v = document.createElement('video');
    const done = r => { clearTimeout(timer); v.removeAttribute('src'); v.load(); resolve(r); };
    const timer = setTimeout(() => done(null), 7000);
    v.preload = 'metadata';
    v.onloadedmetadata = () => done({ duration: v.duration, width: v.videoWidth, height: v.videoHeight });
    v.onerror = () => done(null);
    v.src = url;
  });
}

async function fromHls(url) {
  const list = await loadHls(url);
  if (!list.master) {
    if (list.live) throw new Error(LIVE_MESSAGE);
    return { name: tail(url), duration: list.duration, children: [], variants: [{ label: 'Original', height: 0, bitrate: 0, kind: 'hls', url }] };
  }
  const variants = best(list.variants.map(v => ({ ...v, kind: 'hls', label: label(v.height, v.bitrate) })));
  const smallest = await loadHls(variants.at(-1).url);
  if (smallest.live) throw new Error(LIVE_MESSAGE);
  return { name: tail(url), duration: smallest.duration, children: list.children, variants };
}

async function fromDash(url) {
  const d = await loadDash(url);
  const audio = best(d.audio)[0] || null;
  const video = best(d.video.length ? d.video : d.audio);
  return {
    name: tail(url), duration: d.duration, children: [],
    variants: video.map(v => ({ kind: 'dash', label: label(v.height, v.bitrate), height: v.height, bitrate: v.bitrate, video: v, audio: d.video.length ? audio : null })),
  };
}

async function fromFile(url) {
  const m = await probe(url);
  return {
    name: tail(url), duration: m?.duration || null, children: [], audioOnly: !!m && !m.width, unreadable: !m,
    variants: [{ kind: 'file', url, ext: extOf(url), height: m?.height || 0, bitrate: 0, label: m?.height ? `${m.height}p (original)` : 'Original' }],
  };
}

const load = (url, kind) => {
  const k = kind || (/\.m3u8(\?|$)/i.test(url) ? 'hls' : /\.mpd(\?|$)/i.test(url) ? 'dash' : 'file');
  return k === 'hls' ? fromHls(url) : k === 'dash' ? fromDash(url) : fromFile(url);
};

// O CDN do Facebook/Instagram descreve cada arquivo no parâmetro "efg".
export function assetInfo(url) {
  try {
    const efg = new URL(url).searchParams.get('efg');
    const data = JSON.parse(atob(efg.replace(/-/g, '+').replace(/_/g, '/')));
    return { id: String(data.xpv_asset_id || data.video_id || ''), duration: data.duration_s || null };
  } catch { return { id: '', duration: null }; }
}

// Só o nome do arquivo da miniatura; parâmetros da URL se repetem entre vídeos diferentes.
export function posterTokens(poster) {
  try {
    const path = new URL(poster).pathname;
    const parts = path.split('/').filter(Boolean);
    const stem = parts.at(-1).replace(/\.\w+$/, '');
    const folderId = parts.find(p => /^\d{8,}$/.test(p));
    return [stem, folderId].filter(t => t && t.length >= 8 && /\d/.test(t));
  } catch { return []; }
}

// Várias qualidades do mesmo vídeo viram uma opção só.
export function groupSameAsset(sources) {
  const groups = new Map();
  const out = [];
  for (const s of sources) {
    const url = s.variants[0].url;
    const key = url && (assetInfo(url).id || url.split('?')[0]);
    const first = key && groups.get(key);
    if (!first) { if (key) groups.set(key, s); out.push(s); continue; }
    for (const v of s.variants) if (!first.variants.some(x => x.height === v.height && x.label === v.label)) first.variants.push(v);
    first.variants.sort((a, b) => b.height - a.height);
  }
  return out;
}

/* ---------- escolha ---------- */
export async function findSources(job, status) {
  const c = job.clicked;
  if (c.drm) throw new Error(DRM_MESSAGE);
  if (c.live) throw new Error(LIVE_MESSAGE);
  if (c.site === 'youtube') return youtubeSources(c, status);
  let failure = null;
  const attempt = p => p.catch(e => { failure = e; return null; });

  let siteError = null;
  if (c.site) {
    const found = await siteSources(c).catch(e => { siteError = e; return []; });
    if (found.length) return found;
  }

  // 1) O próprio elemento diz qual é o arquivo.
  const own = [...(c.hints || []), ...(c.srcs || [])].filter(u => /^https?:/.test(u));
  // Manifestos primeiro: trazem todas as qualidades.
  own.sort((a, b) => /\.(m3u8|mpd)(\?|$)/i.test(b) - /\.(m3u8|mpd)(\?|$)/i.test(a));
  let unprobed = null; // arquivo do próprio elemento cujos metadados não deu para ler
  for (const url of own) {
    const s = await attempt(load(url));
    if (s && !s.unreadable) return [{ ...s, match: true }];
    unprobed ||= s;
  }
  if (unprobed) return [{ ...unprobed, match: true }];

  // 2) Player com "blob:": procura entre o que a aba carregou.
  let media = job.media.filter(m => m.frameId === job.frameId);
  if (!media.length) media = job.media;
  media = media.slice().reverse();
  const picked = [...media.filter(m => m.kind !== 'file').slice(0, 25), ...media.filter(m => m.kind === 'file').slice(0, 15)];
  let sources = (await Promise.all(picked.map(m => attempt(load(m.url, m.kind))))).filter(s => s && !s.unreadable);

  const children = new Set(sources.flatMap(s => s.children));
  sources = sources.filter(s => s.children.length || !children.has(s.variants[0].url)); // tira as sublistas já cobertas pela lista principal

  const close = (a, b) => a && b && Math.abs(a - b) <= Math.max(1, b * 0.01);
  // Junta vídeo e áudio entregues em arquivos separados.
  const audios = sources.filter(s => s.audioOnly);
  const videos = sources.filter(s => !s.audioOnly);
  for (const v of videos) {
    const a = v.variants[0].kind === 'file' && audios.find(x => close(x.duration, v.duration));
    if (a) v.variants.forEach(x => (x.audioUrl = a.variants[0].url));
  }
  sources = videos.length ? videos : audios;

  const posterIds = posterTokens(c.poster);
  for (const s of sources) {
    const samePoster = posterIds.some(t => s.variants[0].url?.includes(t));
    s.match = close(s.duration, c.duration) || samePoster;
    s.score = (samePoster ? 2 : 0) + (close(s.duration, c.duration) ? 1 : 0);
  }
  const matches = sources.filter(s => s.match).sort((a, b) => b.score - a.score);
  if (matches.length) return groupSameAsset(matches);
  // Sem correspondência: descarta o que com certeza é outro vídeo.
  sources = sources.filter(s => !(c.duration && s.duration));
  if (sources.length) return groupSameAsset(sources);
  throw siteError || failure || new Error('Não encontrei o arquivo deste vídeo. Dê play por alguns segundos e clique com o botão direito nele de novo. Se ainda falhar, recarregue a página (F5).');
}
