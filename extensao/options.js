import * as store from './lib/store.js';

const $ = id => document.getElementById(id);
const radios = document.querySelectorAll('[name=mode]');
const prefs = await store.getPrefs();
document.querySelector(`[name=mode][value=${prefs.mode}]`).checked = true;
$('folder').value = prefs.folder;

async function save() {
  $('folder').value = store.cleanFolder($('folder').value);
  await store.setPrefs({ mode: document.querySelector('[name=mode]:checked').value, folder: $('folder').value });
  $('status').textContent = 'Salvo.';
}
for (const r of radios) r.addEventListener('change', save);
$('folder').addEventListener('change', () => { radios[1].checked = true; save(); });


import { nativeRequest } from './lib/native.js';
import { makeInstaller } from './lib/setup.js';
const permission = { permissions: ['nativeMessaging'] };
let pending = false, checking = false, working = false, downloadId = null;
const state = text => { $('youtubeState').textContent = text; };
const HELPER_VERSION = '3.3.0';
function result(text) { $('youtubeResult').textContent = text; $('youtubeResult').hidden = !text; }
function buttons(enabled, installing = false) {
  $('youtubeEnable').hidden = enabled || installing;
  $('youtubeDisable').hidden = !enabled && !installing;
  $('youtubeCheck').hidden = !installing && !enabled;
  $('youtubeRepair').hidden = !installing && !enabled;
  $('youtubeShow').hidden = downloadId === null || !installing;
  for (const id of ['youtubeEnable','youtubeDisable','youtubeCheck','youtubeRepair']) $(id).disabled = working;
}
async function probe() {
  if (!await chrome.permissions.contains(permission)) return false;
  try {
    const answer = await nativeRequest({ action: 'ping' });
    return ['yt-dlp','ffmpeg','ffprobe','deno'].every(k => typeof answer?.tools?.[k] === 'string' && answer.tools[k]);
  } catch { return false; }
}
async function check() {
  if (checking || working) return;
  checking = true;
  try {
    const prefs = await store.getPrefs();
    if (!pending && !prefs.youtubeEnabled) { buttons(false); state('Desativado. Nenhum auxiliar será iniciado.'); return; }
    if (await probe()) {
      pending = false;
      await store.setPrefs({ youtubeEnabled: true, youtubePending: false });
      buttons(true); state('Ativado — auxiliar e dependências encontrados.');
    } else {
      await store.setPrefs({ youtubeEnabled: false, youtubePending: true });
      pending = true; buttons(false, true);
      state('Aguardando instalação. Abra o instalador em Downloads e confirme a execução. A extensão verificará automaticamente quando estiver pronto.');
    }
  } finally { checking = false; }
}
async function downloadInstaller() {
  const [template, host] = await Promise.all(['installer.cmd','host.py'].map(async name => {
    const response = await fetch(chrome.runtime.getURL('setup/' + name));
    if (!response.ok) throw new Error('Arquivo do instalador indisponível: ' + name);
    return response.text();
  }));
  const url = URL.createObjectURL(new Blob([makeInstaller(template, host, chrome.runtime.id)], { type: 'application/octet-stream' }));
  try {
    downloadId = await chrome.downloads.download({url, filename: 'mt.Midia-Configurar-YouTube.cmd', saveAs: false, conflictAction: 'uniquify'});
    await chrome.storage.local.set({ youtubeInstallerId: downloadId });
  } finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
}
$('youtubeEnable').addEventListener('click', async () => {
  if (working) return;
  if (!confirm('Ativar YouTube? A extensão poderá comunicar-se com um auxiliar local e, se necessário, baixar um instalador para Python, yt-dlp, FFmpeg e Deno. Nenhum programa será executado sem sua ação.')) return;
  working = true; buttons(false); state('Verificando componentes…');
  try {
    if (!await chrome.permissions.request(permission)) { state('Permissão recusada. YouTube permanece desativado.'); return; }
    pending = true; await store.setPrefs({ youtubePending: true });
    if (await probe()) { pending = false; await store.setPrefs({ youtubeEnabled: true, youtubePending: false }); state('Ativado — dependências já instaladas.'); }
    else { await downloadInstaller(); state('Instalador baixado. Abra-o em Downloads e confirme. A detecção será automática.'); }
  } catch (e) { state('Não foi possível preparar a ativação: ' + e.message); }
  finally { working = false; buttons((await store.getPrefs()).youtubeEnabled, pending); }
});
$('youtubeDisable').addEventListener('click', async () => {
  if (checking || working) return;
  pending = false;
  result('');
  await store.setPrefs({ youtubeEnabled: false, youtubePending: false });
  await chrome.permissions.remove(permission);
  buttons(false); state('Desativado. Os programas já instalados permanecem no Windows.');
});
// Verificação pedida pela pessoa: sempre responde alguma coisa.
$('youtubeCheck').addEventListener('click', async () => {
  const button = $('youtubeCheck');
  button.disabled = true;
  button.textContent = 'Verificando…';
  result('Consultando o auxiliar…');
  const time = () => new Date().toLocaleTimeString('pt-BR');
  try {
    if (!await chrome.permissions.contains(permission)) throw new Error('A permissão para falar com o auxiliar não foi concedida.');
    const answer = await nativeRequest({ action: 'ping' });
    const names = ['yt-dlp', 'ffmpeg', 'ffprobe', 'deno'];
    const missing = names.filter(n => !answer?.tools?.[n]);
    const lines = names.map(n => `${missing.includes(n) ? '✗' : '✓'} ${n}`).join('   ');
    const old = answer?.version !== HELPER_VERSION
      ? '\nHá uma versão nova do auxiliar (necessária para "Abrir pasta" no YouTube): clique em "Baixar instalador novamente" e execute o arquivo.' : '';
    result(`${missing.length ? 'Faltam componentes.' : 'Tudo certo!'} Verificado às ${time()}.\n${lines}${old}`);
  } catch (e) {
    result(`Não foi possível verificar (${time()}): ${e.message}`);
  }
  try { await check(); } catch (e) { state(e.message); }
  button.textContent = 'Verificar instalação';
  button.disabled = false;
});
$('youtubeShow').addEventListener('click', () => { if (downloadId !== null) chrome.downloads.show(downloadId); });
$('youtubeRepair').addEventListener('click', async () => {
  if (working || checking) return;
  working = true; buttons(false, true);
  try {
    if (!await chrome.permissions.request(permission)) throw new Error('Permissão recusada.');
    pending = true; await store.setPrefs({ youtubeEnabled: false, youtubePending: true });
    await downloadInstaller(); state('Abra o novo instalador em Downloads.');
  } catch(e) { state(e.message); }
  finally { working = false; buttons((await store.getPrefs()).youtubeEnabled, pending); }
});
const saved = await chrome.storage.local.get(['youtubePending','youtubeInstallerId']);
pending = saved.youtubePending === true;
downloadId = saved.youtubeInstallerId ?? null;
await check();
setInterval(() => { if (pending) check().catch(e => state(e.message)); }, 5000);
