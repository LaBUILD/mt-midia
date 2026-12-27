/* Descobre em qual vídeo ou imagem o botão direito foi clicado. */
(() => {
  let clicked = null;
  let clickedLocation = null;

  const contains = (el, x, y) => {
    const r = el.getBoundingClientRect();
    return r.width > 20 && r.height > 20 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };

  // Elementos sob o cursor, de cima para baixo, entrando em shadow DOM.
  function stack(root, x, y, seen = new Set()) {
    const out = [];
    for (const el of root.elementsFromPoint(x, y)) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (el.shadowRoot) out.push(...stack(el.shadowRoot, x, y, seen));
      out.push(el);
    }
    return out;
  }

  const parentOf = el => el.parentElement || el.getRootNode()?.host || null;

  function findVideo(path, x, y) {
    const direct = path.find(n => n.tagName === 'VIDEO');
    if (direct) return direct;
    const under = stack(document, x, y);
    const hit = under.find(n => n.tagName === 'VIDEO');
    if (hit) return hit;
    // Vídeo com pointer-events:none ou coberto por camadas do player.
    for (let el = path[0], i = 0; el && i < 8; el = parentOf(el), i++) {
      const roots = [el, el.shadowRoot].filter(Boolean);
      const found = roots.flatMap(r => [...(r.querySelectorAll?.('video') || [])]).filter(v => contains(v, x, y));
      if (found.length) return found[0];
    }
    return null;
  }

  const abs = u => { try { return new URL(u, location.href).href; } catch { return null; } };

  // URLs de mídia escritas em atributos do player (ex.: Reddit, data-src).
  function hintsFrom(video) {
    const out = new Set();
    for (let el = video, i = 0; el && i < 5; el = parentOf(el), i++) {
      if (el !== video && el.querySelectorAll?.('video').length > 1) break; // não mistura com vizinhos
      for (const a of el.attributes || []) {
        if (/^(https?:)?\/\/\S+\.(m3u8|mpd|mp4|webm)(\?\S*)?$/i.test(a.value) || /^\/\S+\.(m3u8|mpd|mp4|webm)(\?\S*)?$/i.test(a.value)) {
          out.add(abs(a.value));
        }
      }
    }
    return [...out].filter(Boolean);
  }

  const SITES = [
    { site: 'youtube', host: /(^|\.)(youtube\.com|youtube-nocookie\.com)$/, link: /^\/(watch\?(.*&)?v=[\w-]{11}|shorts\/[\w-]{11}|embed\/[\w-]{11}|live\/[\w-]{11})/ },
    { site: 'x', host: /(^|\.)(x|twitter)\.com$/, link: /^\/[^/]+\/status\/\d+/ },
    { site: 'instagram', host: /(^|\.)instagram\.com$/, link: /^\/([\w.]+\/)?(p|reel|reels|tv)\/[\w-]{5,}|^\/stories\/[\w.]+\/\d+/ },
    { site: 'facebook', host: /(^|\.)facebook\.com$/, link: /^\/(watch\/?\?(.*&)?v=\d+|reel\/\d+|[^/]+\/videos\/([^/]+\/)?\d+|share\/[vr]\/[\w-]+|video\.php\?v=\d+|stories\/\d+)/ },
  ];

  function permalink(rule, href) {
    let u;
    try { u = new URL(href, location.href); } catch { return null; }
    const path = u.pathname + u.search;
    if (!rule.host.test(u.hostname) || !rule.link.test(path)) return null;
    if (rule.site === 'youtube') {
      const id = u.pathname === '/watch' ? u.searchParams.get('v') : u.pathname.split('/')[2];
      return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? `https://www.youtube.com/watch?v=${id}` : null;
    }
    if (rule.site === 'x') return `https://x.com${u.pathname.match(/^\/[^/]+\/status\/\d+/)[0]}`;
    if (rule.site === 'instagram') return u.origin + u.pathname.replace(/\/(liked_by|comments)\/?$/, '/').replace('/reels/', '/reel/');
    return u.href;
  }

  // Qual publicação contém o vídeo clicado? Nunca pega o link de um vizinho.
  function siteInfo(el, x, y) {
    const rule = SITES.find(r => r.host.test(location.hostname));
    if (!rule) return null;
    const found = url => ({ site: rule.site, page: url });
    const current = permalink(rule, location.href);
    if (rule.site === 'youtube' && current && el.tagName === 'VIDEO' && el.closest('#movie_player, #shorts-player, .html5-video-player')) return found(current);
    // Link diretamente sob o cursor (miniaturas e prévias).
    for (const n of [...stack(document, x, y), el]) {
      const a = n.closest?.('a[href]');
      const url = a && rule.site !== 'x' && permalink(rule, a.href);
      if (url) return found(url);
    }
    if (rule.site === 'x') {
      const a = el.closest('article')?.querySelector('a[href*="/status/"] time')?.closest('a');
      return found((a && permalink(rule, a.href)) || permalink(rule, location.href));
    }
    for (let node = parentOf(el), i = 0; node && node !== document.body && i < 25; node = parentOf(node), i++) {
      if (node.querySelectorAll('video').length > 1) break;
      const urls = [...node.querySelectorAll('a[href]')].map(a => permalink(rule, a.href)).filter(Boolean);
      if (urls.length) return found(urls[0]);
    }
    return found(current);
  }

  const handle = u => u?.match(/^https:\/\/x\.com\/([^/]+)\/status/)?.[1];

  // Nome de quem publicou, lido do próprio post.
  function authorOf(el, info) {
    if (info?.site === 'youtube') return document.querySelector('#channel-name a, ytd-video-owner-renderer a')?.textContent.trim() || '';
    if (info?.site === 'x') return handle(info.page) || '';
    if (info?.site === 'instagram') {
      for (const a of el.closest('article')?.querySelectorAll('a[href]') || []) {
        const m = a.getAttribute('href').match(/^\/([\w.]+)\/(\?.*)?$/);
        if (m && !['explore', 'reels', 'direct'].includes(m[1])) return m[1];
      }
      return location.pathname.match(/^\/(?:stories\/)?([\w.]+)\/(?:p|reel|\d)/)?.[1] || '';
    }
    if (info?.site === 'facebook') {
      // Numa imagem, só procura dentro da própria publicação.
      const post = el.tagName === 'VIDEO' ? null : el.closest('[role=article], [role=dialog]');
      if (el.tagName !== 'VIDEO' && !post) return '';
      for (let node = parentOf(el), i = 0; node && node !== document.body && i < 25; node = parentOf(node), i++) {
        if (post && !post.contains(node)) break;
        if (node.querySelectorAll('video').length > 1) break;
        const title = node.querySelector('h2 a, h3 a, h4 a, h2 strong, h3 strong, h4 strong');
        if (title?.textContent.trim()) return title.textContent.trim().slice(0, 60);
      }
    }
    return '';
  }

  const ids = new WeakMap();
  const byId = new Map();
  let nextId = 1;
  function idOf(el) {
    if (!ids.has(el)) { ids.set(el, nextId); byId.set(nextId, new WeakRef(el)); nextId++; }
    return ids.get(el);
  }

  const isThumb = n => n.tagName === 'IMG' && /video_thumb\//.test(n.src);

  /* ---------- imagens ---------- */
  const backgroundUrl = el => {
    const m = getComputedStyle(el).backgroundImage.match(/url\("(.*?)"\)/);
    return m ? abs(m[1]) : null;
  };
  const imageUrl = el => (el.tagName === 'IMG' ? el.currentSrc || el.src : backgroundUrl(el));

  // <img> sob o cursor; sem isso, um elemento com imagem de fundo.
  function findImage(x, y) {
    const under = stack(document, x, y);
    return under.find(n => n.tagName === 'IMG' && imageUrl(n))
      || under.find(n => {
        if (n === document.body || n === document.documentElement) return false;
        const r = n.getBoundingClientRect();
        return r.width > 40 && r.height > 40 && backgroundUrl(n);
      }) || null;
  }

  // A maior entrada de um srcset.
  function largestOf(srcset) {
    const list = (srcset || '').split(/,\s+|,(?=(?:https?:|\/))/).map(part => {
      const [url, size] = part.trim().split(/\s+/);
      return { url, size: parseFloat(size) || 1 };
    }).filter(e => e.url);
    return list.sort((a, b) => b.size - a.size)[0]?.url || null;
  }

  // Endereços possíveis da mesma imagem: o que está na tela e versões maiores anunciadas.
  function imageCandidates(el) {
    const shown = imageUrl(el);
    const out = [shown];
    if (el.tagName === 'IMG') {
      out.push(largestOf(el.getAttribute('srcset')));
      for (const s of el.closest('picture')?.querySelectorAll('source') || []) {
        const set = s.getAttribute('srcset') || '';
        if (set.split(/[\s,]+/).some(u => u && abs(u) === shown)) out.push(largestOf(set));
      }
    }
    const link = el.closest('a[href]')?.href;
    if (link && /\.(jpe?g|jfif|png|gif|webp|avif|bmp)(\?[^#]*)?$/i.test(link)) out.push(link);
    return [...new Set(out.filter(Boolean).map(abs).filter(Boolean))];
  }

  // Capa que representa um vídeo (miniatura do YouTube, prévia de reel, vídeo do X antes do play).
  function videoCover(el, x, y) {
    const rule = SITES.find(r => r.host.test(location.hostname));
    if (!rule) return null;
    if (rule.site === 'x') return isThumb(el) ? siteInfo(el, x, y) : null;
    for (const n of [...stack(document, x, y), el]) {
      const a = n.closest?.('a[href]');
      const url = a && permalink(rule, a.href);
      if (!url) continue;
      if (rule.site === 'youtube' || /\/(reel|videos|watch|share\/[vr]|video\.php)/.test(new URL(url).pathname)) return { site: rule.site, page: url };
    }
    return null;
  }

  // Publicação da imagem, sem nunca pegar o link de um vizinho.
  function imagePost(el) {
    const rule = SITES.find(r => r.host.test(location.hostname));
    if (!rule || rule.site === 'youtube') return null;
    const here = permalink(rule, location.href);
    const box = el.closest(rule.site === 'facebook' ? '[role=article]' : 'article');
    const link = rule.site === 'x' ? box?.querySelector('a[href*="/status/"] time')?.closest('a')
      : el.closest('a[href]') && permalink(rule, el.closest('a[href]').href) ? el.closest('a[href]')
      : rule.site === 'instagram' ? [...(box?.querySelectorAll('a[href]') || [])].find(a => permalink(rule, a.href)) : null;
    return { site: rule.site, page: (link && permalink(rule, link.href)) || here };
  }

  function describeImage(el) {
    const info = imagePost(el);
    return {
      data: {
        type: 'image',
        candidates: imageCandidates(el),
        alt: (el.alt || el.getAttribute('aria-label') || '').slice(0, 120),
        width: el.naturalWidth || 0, height: el.naturalHeight || 0,
        author: authorOf(el, info),
        ...info,
      },
    };
  }

  // Tudo o que se sabe sobre um vídeo (ou a capa dele) ou uma imagem.
  function describe(el, x, y) {
    if (el.tagName !== 'VIDEO') {
      const cover = videoCover(el, x, y);
      if (cover?.page) {
        return { data: { srcs: [], hints: [], poster: imageUrl(el) || '', currentTime: 0, author: authorOf(el, cover), ...cover } };
      }
      return imageUrl(el) ? describeImage(el) : null;
    }
    const info = siteInfo(el, x, y);
    const author = authorOf(el, info);
    let canvas = null;
    try { canvas = snapshot(el); } catch {}
    const mark = String(idOf(el));
    el.setAttribute('data-mtmidia', mark);
    const srcs = [el.currentSrc, el.src, ...[...el.querySelectorAll('source')].map(s => s.src)];
    return {
      canvas,
      data: {
        srcs: [...new Set(srcs.filter(Boolean))],
        hints: hintsFrom(el),
        poster: el.poster || '',
        duration: Number.isFinite(el.duration) ? el.duration : null,
        live: el.duration === Infinity,
        currentTime: el.currentTime || 0,
        width: el.videoWidth, height: el.videoHeight,
        drm: !!el.mediaKeys,
        mark, author,
        ...info,
      },
    };
  }

  function allVideos(root = document, out = []) {
    out.push(...root.querySelectorAll('video'));
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) allVideos(el.shadowRoot, out);
    return out;
  }

  const center = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

  function smallImage(video) {
    try {
      const c = document.createElement('canvas');
      c.width = 160; c.height = Math.round(160 * video.videoHeight / video.videoWidth) || 90;
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.6);
    } catch { return ''; }
  }

  const visibleNow = r => r.bottom > 0 && r.top < innerHeight;

  // Imagens e GIFs de bom tamanho (ícones e avatares ficam de fora).
  function listImages() {
    const seen = new Set();
    return [...document.querySelectorAll('img')].filter(img => {
      const r = img.getBoundingClientRect();
      const url = imageUrl(img);
      if (isThumb(img) || r.width < 120 || r.height < 120 || !url || seen.has(url)) return false;
      if (img.naturalWidth && img.naturalWidth < 120) return false;
      seen.add(url);
      return true;
    }).map(img => ({ img, visible: visibleNow(img.getBoundingClientRect()) }))
      .sort((a, b) => b.visible - a.visible).slice(0, 60)
      .map(({ img, visible }) => ({
        type: 'image', id: idOf(img), visible, image: imageUrl(img),
        author: authorOf(img, imagePost(img)),
        size: img.naturalWidth ? `${img.naturalWidth}×${img.naturalHeight}` : '',
        gif: /\.gif(\?|$)/i.test(imageUrl(img)),
      }));
  }

  // Usado pela janelinha do ícone.
  globalThis.mtmidia = {
    images: listImages,
    list() {
      const videos = allVideos().filter(v => {
        const r = v.getBoundingClientRect();
        return r.width > 60 && r.height > 60 && (v.currentSrc || v.src || v.poster || v.querySelector('source'));
      });
      const thumbs = [...document.querySelectorAll('img')].filter(isThumb)
        .filter(img => !videos.some(v => contains(v, ...center(img))));
      const page = permalink(SITES[0], location.href);
      if (!videos.length && page) return [{ id: 0, author: document.title.replace(/ - YouTube$/, ''), duration: null, image: '', visible: true }];
      return [...videos, ...thumbs].map(el => {
        const info = siteInfo(el, ...center(el));
        const isVideo = el.tagName === 'VIDEO';
        const r = el.getBoundingClientRect();
        return {
          id: idOf(el),
          author: authorOf(el, info),
          duration: isVideo && Number.isFinite(el.duration) ? el.duration : null,
          image: isVideo ? (el.videoWidth && smallImage(el)) || el.poster : el.src,
          visible: r.bottom > 0 && r.top < innerHeight,
        };
      });
    },
    select(id) {
      if (id === 0) {
        const page = permalink(SITES[0], location.href);
        if (!page) return false;
        clicked = { data: { site: 'youtube', page, srcs: [], hints: [], currentTime: 0 } };
        clickedLocation = location.href;
        return true;
      }
      const el = byId.get(id)?.deref();
      if (!el?.isConnected) return false;
      clicked = describe(el, ...center(el));
      clickedLocation = location.href;
      return !!clicked;
    },
  };

  function snapshot(video) {
    if (!video.videoWidth) return null;
    const c = document.createElement('canvas');
    c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    return c;
  }

  addEventListener('contextmenu', e => {
    clicked = null;
    clickedLocation = location.href;
    const path = e.composedPath().filter(n => n.nodeType === 1);
    // Sem vídeo ali: imagem, GIF ou a capa de um vídeo que ainda não tocou.
    const el = findVideo(path, e.clientX, e.clientY) || findImage(e.clientX, e.clientY);
    if (el) clicked = describe(el, e.clientX, e.clientY);
  }, true);

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg.type !== 'getClicked') return;
    if (!clicked || clickedLocation !== location.href) return reply(null);
    if (clicked.data.type === 'image') {
      const data = { ...clicked.data, frameUrl: location.href, title: document.title };
      // Endereços "blob:" só existem dentro da página: leva o conteúdo junto.
      Promise.all(data.candidates.map(async url => {
        if (!url.startsWith('blob:')) return url;
        try {
          const blob = await (await fetch(url)).blob();
          return await new Promise(done => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(blob); });
        } catch { return null; }
      })).then(list => reply({ ...data, candidates: list.filter(Boolean) }));
      return true;
    }
    let frame = null;
    try { frame = clicked.canvas?.toDataURL('image/png') || null; } catch {} // vídeo de outro domínio: bloqueado
    // No Facebook os endereços do vídeo costumam já estar dentro da própria página.
    const pageData = clicked.data.site !== 'facebook' ? [] : [...document.querySelectorAll('script[type="application/json"]')]
      .map(s => s.textContent).filter(t => /browser_native|playable_url|progressive_url/.test(t)).slice(0, 40);
    reply({ ...clicked.data, pageData, frame, frameUrl: location.href, title: document.title });
  });
})();
