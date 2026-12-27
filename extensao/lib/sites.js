/* Instagram e Facebook: lê os dados da publicação usando a sessão que já está aberta no navegador. */
const kbps = b => (b ? `${Math.round(b / 1000)} kbps` : '');
export const label = (h, b) => (h && b ? `${h}p (${kbps(b)})` : h ? `${h}p` : kbps(b) || 'Original');
const sortVariants = list => list.sort((a, b) => b.height - a.height || b.bitrate - a.bitrate);
const file = (url, height, label) => ({ kind: 'file', url, ext: 'mp4', height: height || 0, bitrate: 0, label: label || (height ? `${height}p` : 'Original') });
const fileName = u => { try { return new URL(u).pathname.split('/').pop().replace(/\.\w+$/, ''); } catch { return ''; } };

/* ---------- Instagram ---------- */
export function instagramId(page) {
  const path = new URL(page).pathname;
  const story = path.match(/^\/stories\/[\w.]+\/(\d+)/);
  if (story) return story[1];
  const code = path.match(/\/(?:p|reel|reels|tv)\/([\w-]+)/)?.[1];
  if (!code) return null;
  const table = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const short = code.length > 28 ? code.slice(0, -28) : code;
  return [...short].reduce((n, ch) => n * 64n + BigInt(table.indexOf(ch)), 0n).toString();
}

export function parseInstagram(data) {
  const post = data?.items?.[0];
  if (!post) return [];
  const out = [];
  for (const m of post.carousel_media || [post]) {
    if (!m.video_versions?.length) continue;
    const seen = new Set();
    const variants = m.video_versions.filter(v => !seen.has(`${v.width}x${v.height}`) && seen.add(`${v.width}x${v.height}`))
      .map(v => file(v.url, Math.min(v.width, v.height), v.width ? `${v.width}×${v.height}` : ''));
    out.push({
      name: `${post.user?.username || 'instagram'} ${out.length + 1}`,
      author: post.user?.username || '',
      duration: m.video_duration || null,
      thumbs: (m.image_versions2?.candidates || []).map(c => fileName(c.url)),
      variants: sortVariants(variants),
    });
  }
  return out;
}

async function instagramData(id) {
  const res = await fetch(`https://www.instagram.com/api/v1/media/${id}/info/`, {
    credentials: 'include', headers: { 'X-IG-App-ID': '936619743392459' },
  });
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) {
    throw new Error('O Instagram não liberou os dados do vídeo. Confira se você está conectado na sua conta neste navegador.');
  }
  return res.json();
}

async function instagram(page) {
  const id = instagramId(page);
  return id ? parseInstagram(await instagramData(id)) : [];
}

// Imagem clicada num post: é foto (devolve a maior versão) ou capa de um vídeo?
export function matchInstagramImage(data, src) {
  const post = data?.items?.[0];
  const name = fileName(src);
  if (!post || !name) return null;
  for (const m of post.carousel_media || [post]) {
    const candidates = m.image_versions2?.candidates || [];
    if (!candidates.some(c => fileName(c.url) === name)) continue;
    const largest = [...candidates].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return { video: !!m.video_versions?.length, url: largest.url, author: post.user?.username || '' };
  }
  return null;
}

export async function instagramImage(page, src) {
  const id = instagramId(page);
  return id ? matchInstagramImage(await instagramData(id), src) : null;
}

/* ---------- Facebook ---------- */
export const facebookId = url => url.match(/(?:\/videos\/(?:[^/?]+\/)?|\/reel\/|[?&]v=|\/stories\/)(\d{5,})/)?.[1] || null;

// Percorre os JSONs da página guardando só os endereços ligados ao ID pedido.
export function parseFacebook(texts, id) {
  const found = new Map(); // url -> rótulo
  let duration = null, author = '';
  const add = (url, label) => { if (typeof url === 'string' && url.startsWith('https://') && !found.has(url)) found.set(url, label); };
  const walk = (node, owner) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(n => walk(n, owner));
    const own = node.videoId || node.video_id || (node.__typename === 'Video' || node.videoDeliveryResponseFragment || node.videoDeliveryLegacyFields ? node.id : null);
    if (own) owner = String(own);
    if (owner === id) {
      add(node.browser_native_hd_url || node.playable_url_quality_hd || node.hd_src_no_ratelimit || node.hd_src, 'HD');
      add(node.browser_native_sd_url || node.playable_url || node.sd_src_no_ratelimit || node.sd_src, 'SD');
      for (const p of node.progressive_urls || []) add(p.progressive_url, p.metadata?.quality || 'SD');
      author ||= node.owner?.name || node.video_owner?.name || '';
      if (node.playable_duration_in_ms) duration = node.playable_duration_in_ms / 1000;
    }
    for (const value of Object.values(node)) walk(value, owner);
  };
  for (const text of texts) {
    try { walk(JSON.parse(text), null); } catch {}
  }
  if (!found.size) return [];
  const variants = [...found].map(([url, label]) => file(url, 0, label)).sort((a, b) => (b.label === 'HD') - (a.label === 'HD'));
  // Mesmo rótulo repetido: mantém um de cada.
  const unique = variants.filter((v, i) => variants.findIndex(x => x.label === v.label) === i);
  return [{ name: `facebook ${id}`, author, duration, variants: unique }];
}

const scriptsOf = html => [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('script[type="application/json"]')].map(s => s.textContent);

async function facebook(page, clicked) {
  let id = facebookId(page);
  if (id) {
    const here = parseFacebook(clicked.pageData || [], id);
    if (here.length) return here;
  }
  const res = await fetch(page, { credentials: 'include' });
  if (!res.ok) throw new Error(`O Facebook recusou o pedido (HTTP ${res.status}).`);
  id ||= facebookId(res.url);
  return id ? parseFacebook(scriptsOf(await res.text()), id) : [];
}

/* ---------- X ---------- */
const thumbKey = u => { try { return new URL(u).pathname.replace(/\.\w+$/, ''); } catch { return ''; } };

export function pickTweetMedia(tweet, poster) {
  const media = [tweet, tweet.quoted_tweet].flatMap(t => t?.mediaDetails || []).filter(m => m.video_info);
  const exact = media.filter(m => poster && thumbKey(m.media_url_https) === thumbKey(poster));
  return (exact.length ? exact : media).map(m => ({
    name: thumbKey(m.media_url_https).split('/').pop(),
    duration: (m.video_info.duration_millis || 0) / 1000 || null,
    match: exact.length > 0 || media.length === 1,
    variants: sortVariants(m.video_info.variants.filter(v => v.content_type === 'video/mp4').map(v => {
      const height = Number(v.url.match(/\/(\d+)x(\d+)\//)?.[2]) || 0;
      return { ...file(v.url, height), bitrate: v.bitrate || 0, label: label(height, v.bitrate) };
    })),
  }));
}

async function x(page, clicked) {
  const id = page.match(/\/status\/(\d+)/)?.[1];
  if (!id) return [];
  const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
  const res = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=${token}&lang=en`);
  return res.ok ? pickTweetMedia(await res.json(), clicked.poster) : [];
}

/* Devolve [] quando não consegue; quem chamou tenta o método geral. */
export async function siteSources(clicked) {
  const resolver = { x, instagram, facebook }[clicked.site];
  if (!resolver || !clicked.page) return [];
  let list = await resolver(clicked.page, clicked);
  if (clicked.site === 'x') return list;
  if (list.length > 1) { // carrossel: acha o item clicado pela miniatura ou duração
    const poster = fileName(clicked.poster);
    let hit = list.filter(s => poster && s.thumbs?.includes(poster));
    if (!hit.length && clicked.duration) hit = list.filter(s => s.duration && Math.abs(s.duration - clicked.duration) < 1);
    if (hit.length === 1) list = hit;
  }
  const differs = s => clicked.duration && s.duration && Math.abs(s.duration - clicked.duration) > 3;
  return list.map(s => ({ ...s, match: list.length === 1 && !differs(s) }));
}
