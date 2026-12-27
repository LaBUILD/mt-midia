import { putJob } from './lib/store.js';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => chrome.contextMenus.create({ id: 'mtmidia', title: 'mt.Midia', contexts: ['all'] }));
});

/* ---------- registro das mídias que cada aba carregou ---------- */
let queue = Promise.resolve();
const enqueue = fn => (queue = queue.then(fn).catch(console.error));

function classify(url, type) {
  const path = url.split(/[?#]/)[0].toLowerCase();
  if (path.endsWith('.m3u8') || type.includes('mpegurl')) return 'hls';
  if (path.endsWith('.mpd') || type.includes('dash+xml')) return 'dash';
  if (/\.(m4s|ts|cmfv|cmfa)$/.test(path) || type.includes('mp2t') || type.includes('iso.segment')) return null;
  if (/\.(mp4|webm|m4v|mov|m4a|mp3|ogv)$/.test(path) || /^(video|audio)\//.test(type)) return 'file';
  return null;
}

chrome.webRequest.onHeadersReceived.addListener(details => {
  if (details.tabId < 0 || details.statusCode >= 400) return;
  try { if (/(^|\.)googlevideo\.com$/.test(new URL(details.url).hostname)) return; } catch {}
  const header = n => details.responseHeaders?.find(h => h.name.toLowerCase() === n)?.value || '';
  const kind = classify(details.url, header('content-type').toLowerCase());
  if (!kind) return;
  // Alguns sites (Instagram/Facebook) pedem pedaços do arquivo pela própria URL.
  const url = details.url.replace(/([?&])(bytestart|byteend)=\d+(?=&|$)/g, '$1').replace(/\?&+/, '?').replace(/&{2,}/g, '&').replace(/[?&]+$/, '');
  const size = Number(header('content-range').split('/')[1] || header('content-length')) || 0;
  if (kind === 'file' && size && size < 30000 && !header('content-range')) return;
  enqueue(async () => {
    const key = `media:${details.tabId}`;
    const list = (await chrome.storage.session.get(key))[key] || [];
    const rest = list.filter(m => m.url !== url);
    rest.push({ url, kind, size, frameId: details.frameId, time: Date.now() });
    await chrome.storage.session.set({ [key]: rest.slice(-80) });
  });
}, { urls: ['http://*/*', 'https://*/*'], types: ['xmlhttprequest', 'media', 'other', 'object'] }, ['responseHeaders']);

chrome.webRequest.onBeforeRequest.addListener(details => {
  if (details.tabId >= 0) enqueue(() => chrome.storage.session.remove(`media:${details.tabId}`));
}, { urls: ['<all_urls>'], types: ['main_frame'] });

chrome.tabs.onRemoved.addListener(tabId => enqueue(() => chrome.storage.session.remove(`media:${tabId}`)));

/* No feed do Facebook o ID do vídeo clicado fica só nos dados internos do player. */
async function facebookVideoId(tabId, frameId, mark) {
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] }, world: 'MAIN', args: [mark],
      func: mark => {
        const video = document.querySelector(`video[data-mtmidia="${mark}"]`);
        const KEYS = ['videoID', 'videoId', 'video_id', 'videoFBID'];
        const search = root => {
          const todo = [[root, 0]], seen = new Set();
          while (todo.length && seen.size < 300) {
            const [o, depth] = todo.shift();
            if (!o || typeof o !== 'object' || seen.has(o) || o instanceof Node || o === window) continue;
            seen.add(o);
            for (const k of Object.keys(o)) {
              let v;
              try { v = o[k]; } catch { continue; }
              if (KEYS.includes(k) && /^\d{5,}$/.test(String(v))) return String(v);
              if (depth < 4 && k !== 'return' && k !== '_owner') todo.push([v, depth + 1]);
            }
          }
          return null;
        };
        for (let el = video, i = 0; el && i < 15; el = el.parentElement, i++) {
          if (el.querySelectorAll('video').length > 1) break; // não mistura com o vizinho
          const key = Object.keys(el).find(k => k.startsWith('__reactProps'));
          const id = key && search(el[key]);
          if (id) return id;
        }
        return null;
      },
    });
    return r?.result || null;
  } catch { return null; }
}

/* ---------- abrir a janela de download ---------- */
async function openDownloader(format, info, tab) {
  let clicked = null, error = null;
  try {
    clicked = await chrome.tabs.sendMessage(tab.id, { type: 'getClicked' }, { frameId: info.frameId || 0 });
  } catch {
    error = 'Não consegui acessar a página. Se ela já estava aberta quando você instalou a extensão, recarregue (F5) e tente de novo. Páginas internas do navegador não são suportadas.';
  }
  // Reserva: o navegador informa a URL quando o clique cai direto num <video>.
  if (!clicked && info.mediaType === 'video' && info.srcUrl) {
    clicked = { srcs: [info.srcUrl], hints: [], frameUrl: info.frameUrl || info.pageUrl, title: tab.title };
    error = null;
  }
  if (!clicked && info.mediaType === 'image' && info.srcUrl) {
    clicked = { type: 'image', candidates: [info.srcUrl], alt: '', author: '', frameUrl: info.frameUrl || info.pageUrl, title: tab.title };
    error = null;
  }
  if (!clicked?.site && clicked?.type !== 'image') {
    try {
      const u = new URL(info.frameUrl || info.pageUrl || tab.url);
      const id = u.pathname === '/watch' ? u.searchParams.get('v') : u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})(?:\/|$)/)?.[1];
      if (/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(u.hostname) && /^[\w-]{11}$/.test(id || '')) {
        clicked = { ...(clicked || {}), site: 'youtube', page: `https://www.youtube.com/watch?v=${id}`, srcs: [], hints: [], frameUrl: u.href };
        error = null;
      }
    } catch {}
  }
  if (clicked?.site === 'facebook' && clicked.mark) {
    const found = await facebookVideoId(tab.id, info.frameId || 0, clicked.mark);
    if (found) clicked.page = `https://www.facebook.com/watch/?v=${found}`;
  }
  await queue;
  const key = `media:${tab.id}`;
  const media = (await chrome.storage.session.get(key))[key] || [];
  const job = { format, clicked, error, media, frameId: info.frameId || 0, pageUrl: info.pageUrl, title: tab.title };
  const id = crypto.randomUUID();
  await putJob(id, job);
  await chrome.windows.create({ url: `download.html?job=${id}`, type: 'popup', width: 500, height: 780 });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'mtmidia' && tab) openDownloader('mp4', info, tab);
});

// Pedido da janelinha do ícone.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type !== 'open' || !sender.url?.startsWith(chrome.runtime.getURL('popup.html'))) return;
  chrome.tabs.get(msg.tabId).then(tab => openDownloader('mp4', { frameId: msg.frameId, pageUrl: tab.url }, tab)).then(() => reply({ ok: true }), e => reply({ ok: false, error: e.message }));
  return true;
});
