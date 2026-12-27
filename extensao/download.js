import { findSources } from './lib/sources.js';
import { convert } from './lib/convert.js';
import * as store from './lib/store.js';
import { imageVariants, largerVersions, toGif, toPng } from './lib/images.js';
import { instagramImage } from './lib/sites.js';
import { nativeRequest } from './lib/native.js';

const $ = id => document.getElementById(id);
const status = (text, p) => {
  $('status').textContent = text;
  $('progress').hidden = p === null;
  if (typeof p === 'number') $('progress').value = p; else $('progress').removeAttribute('value');
};
const say = text => status(text, null);

// Botões que aparecem depois de salvar.
let reveal = null;
function saved(path, open) {
  say(`Pronto! Salvo em:\n${path}`);
  reveal = open;
  $('after').hidden = false;
}
$('closeWindow').addEventListener('click', () => window.close());
$('openFolder').addEventListener('click', async () => {
  try { await reveal(); } catch (e) {
    const old = /Ação inválida/.test(e.message);
    $('status').textContent += old
      ? '\n\nPara abrir a pasta de vídeos do YouTube, atualize o auxiliar: nas opções, clique em "Baixar instalador novamente" e execute o arquivo.'
      : `\n\nNão consegui abrir a pasta: ${e.message}`;
  }
});

const job = await store.getJob(new URLSearchParams(location.search).get('job'));
let sources = [], sourceError = '', result = null, busy = false, nameEdited = false;

// Alguns servidores só entregam o vídeo se o pedido parecer vir do site original.
async function spoofReferer(url) {
  const tab = await chrome.tabs.getCurrent();
  if (!tab || !/^https?:/.test(url)) return;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [tab.id],
    addRules: [{
      id: tab.id,
      condition: { tabIds: [tab.id], urlFilter: '|http', resourceTypes: ['xmlhttprequest', 'media'] },
      action: { type: 'modifyHeaders', requestHeaders: [
        { header: 'referer', operation: 'set', value: url },
        { header: 'origin', operation: 'set', value: new URL(url).origin },
      ] },
    }],
  });
}

/* ---------- imagens e GIFs ---------- */
let images = [], previewUrl = '';
const picture = () => images[$('quality').value || 0];
const TYPE = { 'image/jpeg': 'JPG', 'image/svg+xml': 'SVG', 'image/x-icon': 'ICO' };
const typeName = t => TYPE[t] || t.split('/')[1].toUpperCase();

// O botão diz o que vai sair: "Baixar MP4", "Baixar PNG"…
const nameButton = () => { $('go').textContent = `Baixar ${$('format').value.toUpperCase()}`; };

function renderImage() {
  nameButton();
  const image = picture();
  const animated = image?.frames > 1;
  $('qualityBox').hidden = images.length < 2;
  $('timeBox').hidden = !animated || $('format').value !== 'png';
  $('go').disabled = busy || !image;
  $('warn').hidden = true;
  if (!image) return;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  $('preview').src = previewUrl = URL.createObjectURL(new Blob([image.bytes], { type: image.type }));
  $('preview').hidden = false;
  say(`Arquivo original: ${typeName(image.type)}${animated ? ' animado' : ''}, ${image.width}×${image.height}`);
}

// Nome: quem publicou + post; sem isso, o nome do arquivo, o texto alternativo ou o título.
function suggestImageName(c) {
  if (nameEdited) return;
  const post = c.page?.match(/\/(?:status|p)\/([\w-]+)|[?&]fbid=(\d+)/);
  const id = (post?.[1] || post?.[2] || '').slice(-8);
  let stem = '';
  try {
    const url = c.candidates.find(u => /^https?:/.test(u));
    stem = decodeURIComponent(new URL(url).pathname.split('/').pop()).replace(/\.\w{2,5}(:\w+)?$/, '');
  } catch {}
  const readable = /[a-zà-ú]{3}/i.test(stem) && stem.length <= 60 && !/[0-9a-f]{16}|\d{8}/i.test(stem) && !(/\d/.test(stem) && /[a-z]/.test(stem) && /[A-Z]/.test(stem));
  const title = (job.title || c.title || '').replace(/^\(\d+\)\s*/, '').replace(/\s*[|\-–•\/]\s*(Facebook|Instagram|X|YouTube)\s*$/i, '');
  const date = new Date().toISOString().slice(0, 10);
  const name = c.author ? `${c.author} - ${id || date}` : (readable && stem) || c.alt.trim().slice(0, 60) || title || `imagem - ${date}`;
  $('name').value = name.slice(0, 80);
}

// Devolve false quando a "imagem" era, na verdade, a capa de um vídeo do Instagram.
async function startImage(c) {
  $('title').textContent = 'Baixar imagem';
  $('preview').classList.add('inteira'); // a imagem aparece sem corte
  status('Carregando a imagem…');
  await spoofReferer(c.frameUrl);
  let extra = [];
  if (c.site === 'instagram' && c.page) {
    try {
      const found = await instagramImage(c.page, c.candidates[0]);
      if (found?.video) return false;
      if (found) { extra = [found.url]; c.author ||= found.author; }
    } catch {} // sem acesso aos dados do post: usa o que está na tela
  }
  $('format').replaceChildren(new Option('PNG (imagem)', 'png'), new Option('GIF', 'gif'));
  $('timeBox').querySelector('span').textContent = 'Momento do quadro (s)';
  $('time').value = '0';
  suggestImageName(c);
  try {
    images = await imageVariants([...extra, ...c.candidates.flatMap(largerVersions), ...c.candidates]);
    $('quality').replaceChildren(...images.map((v, i) => new Option(`${typeName(v.type)}, ${v.width}×${v.height}${i ? '' : ' (maior)'}`, i)));
    $('format').value = images[0].type === 'image/gif' || images[0].frames > 1 ? 'gif' : 'png';
    renderImage();
  } catch (e) {
    say(`Erro: ${e.message}`);
  }
  return true;
}

const variant = () => sources[$('source').value]?.variants[$('quality').value];
const useScreenFrame = () => $('format').value === 'png' && $('quality').value === 'screen';
const ready = () => (job.clicked.type === 'image' ? !!picture() : !!(sources.length || useScreenFrame()));

function fillQualities() {
  const q = $('quality');
  q.replaceChildren();
  const c = job.clicked;
  if ($('format').value === 'png' && c?.frame) q.add(new Option(`Como está na tela (${c.width}×${c.height})`, 'screen'));
  sources[$('source').value]?.variants.forEach((v, i) => q.add(new Option(v.label, i)));
}

function render() {
  if (job?.clicked?.type === 'image') return renderImage();
  nameButton();
  const f = $('format').value;
  fillQualities();
  $('qualityBox').hidden = f === 'mp3' || !$('quality').options.length;
  $('bitrateBox').hidden = f !== 'mp3';
  $('gifBox').hidden = f !== 'gif';
  $('timeBox').hidden = f !== 'png' || useScreenFrame();
  const ready = !!job?.clicked && (sources.length > 0 || useScreenFrame());
  $('go').disabled = busy || !ready;
  const s = sources[$('source').value];
  let warn = '';
  if (sources.length > 1) warn = 'Há mais de um vídeo possível. Confira a duração antes de baixar.';
  else if (s && !s.match) warn = 'Não consegui confirmar que este é o vídeo clicado. Confira o arquivo depois de baixar.';
  if (!s && sourceError) warn = sourceError;
  $('warn').textContent = warn;
  $('warn').hidden = !warn;
}

async function save() {
  const { blob, name, mode, folder } = result;
  const url = URL.createObjectURL(blob);
  const direct = mode === 'folder';
  say(direct ? 'Salvando…' : 'Escolha onde salvar…');
  const id = await chrome.downloads.download({
    url, filename: direct ? `${folder}/${name}` : name, saveAs: !direct, conflictAction: 'uniquify',
  });
  let finished = false;
  const check = async () => {
    const [item] = await chrome.downloads.search({ id });
    if (finished || !item || item.state === 'in_progress') return;
    finished = true;
    chrome.downloads.onChanged.removeListener(onChange);
    URL.revokeObjectURL(url);
    if (item.state !== 'complete') return say('O download foi interrompido. Clique em Baixar para tentar de novo.');
    saved(item.filename || name, () => chrome.downloads.show(id));
  };
  const onChange = delta => { if (delta.id === id && delta.state) check(); };
  chrome.downloads.onChanged.addListener(onChange);
  await check(); // arquivos pequenos podem terminar antes de o aviso ser registrado
}

// Nome sugerido: quem publicou + identificador do post; sem autor, o título.
function suggestName() {
  if (nameEdited) return;
  const c = job.clicked;
  const author = sources[$('source').value]?.author || c.author;
  const post = c.page?.match(/\/(?:status|p|reel|reels|tv|videos)\/(?:[^/?]+\/)?([\w-]+)|[?&]v=([\w-]+)/);
  const id = (post?.[1] || post?.[2] || '').slice(-8);
  const title = (job.title || '').replace(/^\(\d+\)\s*/, '').replace(/\s*[|\-–•\/]\s*(Facebook|Instagram|X|YouTube)\s*$/i, '');
  const generic = /^(facebook|instagram|x|home( \/ x)?)?$/i.test(title);
  const base = (c.site === 'youtube' && sources[0]?.name) || author || (generic ? 'video' : title);
  const stamp = new Date().toISOString().slice(0, 10);
  $('name').value = `${base} - ${id || (author || generic ? stamp : '')}`.replace(/ - $/, '').slice(0, 80);
}

function fileName(ext) {
  const base = $('name').value.replace(/[<>:"/\\|?*\x00-\x1f~]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 100);
  return `${base || 'video'}.${ext}`;
}

$('go').addEventListener('click', async () => {
  const format = $('format').value;
  const mode = document.querySelector('[name=mode]:checked').value;
  const folder = store.cleanFolder($('folder').value);
  busy = true; $('go').disabled = true;
  $('after').hidden = true;
  try {
    let blob;
    if (job.clicked.type === 'image') {
      const image = picture();
      blob = format === 'gif' ? await toGif(image, status) : await toPng(image, Math.max(0, Number($('time').value) || 0));
    } else if (useScreenFrame()) blob = await (await fetch(job.clicked.frame)).blob();
    else {
      const opts = {
        bitrate: Number($('bitrate').value), fps: Number($('fps').value), width: Number($('width').value),
        start: Math.max(0, Number($('start').value) || 0), length: Math.min(60, Math.max(0.5, Number($('length').value) || 6)),
        time: Math.max(0, Number($('time').value) || 0),
      };
      const selected = variant();
      if (selected?.kind === 'native') {
        if (!(await store.getPrefs()).youtubeEnabled) throw new Error('Suporte ao YouTube desativado.');
        const done = await nativeRequest({ action: 'download', url: selected.url, height: selected.height, format, opts, name: fileName(format), mode, folder }, status);
        saved(done.path, () => nativeRequest({ action: 'reveal', path: done.path }));
        return;
      }
      blob = await convert(selected, format, opts, status);
    }
    result = { blob, name: fileName(format), mode, folder };
    await save();
  } catch (e) {
    if (/cancel/i.test(e.message) || e.name === 'AbortError') say('Salvamento cancelado. Clique em Baixar para tentar de novo.');
    else say(`Erro: ${e.message}`);
  } finally {
    busy = false; $('go').disabled = !ready();
  }
});

for (const r of document.querySelectorAll('[name=mode]')) r.addEventListener('change', () => store.setPrefs({ mode: r.value }));
$('folder').addEventListener('change', async () => {
  $('folder').value = store.cleanFolder($('folder').value);
  document.querySelector('[name=mode][value=folder]').checked = true;
  await store.setPrefs({ mode: 'folder', folder: $('folder').value });
});
$('name').addEventListener('input', () => (nameEdited = true));
$('format').addEventListener('change', render);
$('source').addEventListener('change', () => { render(); suggestName(); });
$('quality').addEventListener('change', () => {
  if (job?.clicked?.type === 'image') return renderImage();
  $('timeBox').hidden = $('format').value !== 'png' || useScreenFrame();
  $('go').disabled = busy || !ready();
});

const prefs = await store.getPrefs();
document.querySelector(`[name=mode][value=${prefs.mode}]`).checked = true;
$('folder').value = prefs.folder;

if (!job?.clicked) {
  say(job?.error || 'Não achei nenhum vídeo ou imagem onde você clicou. Clique com o botão direito bem em cima (se for vídeo, dê play antes).');
} else if (job.clicked.type !== 'image' || !(await startImage(job.clicked))) {
  if (job.clicked.type === 'image') { // capa de vídeo: segue o caminho de vídeo
    job.clicked = { ...job.clicked, type: undefined, srcs: [], hints: [], currentTime: 0, poster: job.clicked.candidates[0] };
  }
  const c = job.clicked;
  $('title').textContent = 'Baixar vídeo';
  $('preview').classList.remove('inteira');
  $('format').value = job.format;
  $('start').value = $('time').value = (c.currentTime || 0).toFixed(1);
  if (c.frame) { $('preview').src = c.frame; $('preview').hidden = false; }
  else if (/^https?:/.test(c.poster)) { $('preview').src = c.poster; $('preview').hidden = false; }
  suggestName();
  render();
  async function discover() {
    $('enableNative').hidden = true;
    sources = []; sourceError = ''; $('source').replaceChildren();
    busy = true; render();
    try {
      if (c.site === 'youtube' && !c.drm && !c.live) {
        const permitted = await chrome.permissions.contains({ permissions: ['nativeMessaging'] });
        if (!(await store.getPrefs()).youtubeEnabled || !permitted) throw new Error('Suporte ao YouTube desativado ou não configurado. Ative nas opções. O PNG da tela continua disponível quando capturado.');
      } else if (c.site !== 'youtube') await spoofReferer(c.frameUrl);
      status('Procurando o vídeo…');
      sources = await findSources(job, status);
      sources.forEach((s, i) => {
        const d = s.duration ? `${Math.floor(s.duration / 60)}:${String(Math.floor(s.duration % 60)).padStart(2, '0')}` : 'duração ?';
        $('source').add(new Option(`${i + 1}. ${d}, ${s.variants[0].height || '?'}p, ${s.name.slice(0, 40)}`, i));
      });
      $('sourceBox').hidden = sources.length < 2;
      suggestName(); say('');
    } catch (e) {
      sourceError = e.message;
      $('enableNative').hidden = c.site !== 'youtube' || c.drm || c.live;
      say('');
    } finally { busy = false; render(); }
  }
  $('enableNative').addEventListener('click', async () => {
    try {
      await chrome.runtime.openOptionsPage();
    } catch (e) { say(e.message); }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.youtubeEnabled || c.site !== 'youtube') return;
    if (!busy) discover();
  });
  await discover();
}
