const $ = id => document.getElementById(id);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

const time = d => (d ? `${Math.floor(d / 60)}:${String(Math.floor(d % 60)).padStart(2, '0')}` : 'Duração desconhecida');

let items = [], kind = null; // null: escolhe sozinho (vídeos, se houver)

async function refresh() {
  $('status').textContent = 'Procurando mídias…';
  $('list').replaceChildren();
  let results;
  try {
    results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: () => (globalThis.mtmidia ? [...globalThis.mtmidia.list(), ...(globalThis.mtmidia.images?.() || [])] : null),
    });
  } catch {
    $('status').textContent = 'Esta página não permite extensões.';
    return;
  }
  if (results.every(r => r.result === null)) {
    $('status').textContent = 'Recarregue a página (F5) e tente de novo.';
    return;
  }
  items = results.flatMap(r => (r.result || []).map(v => ({ ...v, type: v.type || 'video', frameId: r.frameId })))
    .sort((a, b) => b.visible - a.visible); // os que estão na tela primeiro
  show();
}

function show() {
  const videos = items.filter(i => i.type === 'video');
  const images = items.filter(i => i.type === 'image');
  const current = kind || (videos.length || !images.length ? 'video' : 'image');
  const list = current === 'video' ? videos : images;
  $('kinds').hidden = !items.length;
  for (const b of $('kinds').children) {
    const total = document.createElement('span');
    total.textContent = b.dataset.kind === 'video' ? videos.length : images.length;
    b.replaceChildren(b.dataset.kind === 'video' ? 'Vídeos' : 'Imagens', total);
    b.setAttribute('aria-pressed', b.dataset.kind === current);
  }
  $('list').replaceChildren();
  $('status').textContent = list.length ? ''
    : items.length ? `Nenhum${current === 'video' ? ' vídeo' : 'a imagem'} aqui.`
      : 'Nenhum vídeo ou imagem carregado. Role a página e clique em Atualizar.';
  const groups = [['Na tela agora', list.filter(v => v.visible)], ['No resto da página', list.filter(v => !v.visible)]].filter(g => g[1].length);
  for (const [name, group] of groups) {
    if (groups.length > 1) $('list').append(Object.assign(document.createElement('h2'), { textContent: name }));
    const ul = document.createElement('ul');
    ul.append(...group.map(v => row(v, current, list.indexOf(v) + 1)));
    $('list').append(ul);
  }
}

function row(v, type, number) {
  const li = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  const thumb = document.createElement(v.image ? 'img' : 'div');
  thumb.className = 'thumb';
  if (v.image) { thumb.src = v.image; thumb.alt = ''; }
  const text = document.createElement('span');
  const name = document.createElement('b');
  name.textContent = v.author || `${type === 'video' ? 'Vídeo' : 'Imagem'} ${number}`;
  const detail = document.createElement('small');
  detail.textContent = type === 'video' ? time(v.duration) : [v.gif ? 'GIF' : '', v.size].filter(Boolean).join(' ');
  text.append(name, detail);
  button.append(thumb, text, $('baixar').content.cloneNode(true));
  button.addEventListener('click', () => open(v));
  li.append(button);
  return li;
}

async function open(v) {
  const [r] = await chrome.scripting.executeScript({
    target: { tabId: tab.id, frameIds: [v.frameId] }, args: [v.id], func: id => globalThis.mtmidia?.select(id) ?? false,
  });
  if (!r?.result) { $('status').textContent = 'Esse item saiu da página. Clique em Atualizar.'; return; }
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'open', tabId: tab.id, frameId: v.frameId });
    if (!reply?.ok) throw new Error(reply?.error || 'Não consegui abrir a janela.');
    close();
  } catch (e) { $('status').textContent = e.message; }
}

for (const b of $('kinds').children) b.addEventListener('click', () => { kind = b.dataset.kind; show(); });
$('refresh').addEventListener('click', refresh);
$('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
refresh();

try {
  const host = new URL(tab.url).hostname;
  if (/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/.test(host)) {
    const { youtubeEnabled } = await chrome.storage.local.get('youtubeEnabled');
    $('youtubeHint').hidden = false;
    $('youtubeLabel').textContent = youtubeEnabled ? 'YouTube ativado.' : 'YouTube desativado.';
    $('youtubeOptions').addEventListener('click', () => chrome.runtime.openOptionsPage());
  }
} catch {}
