/* Pedidos de download e preferência de onde salvar. */
function db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('baixador', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction('kv', mode);
    const r = fn(t.objectStore('kv'));
    t.oncomplete = () => { d.close(); resolve(r.result); };
    t.onerror = () => reject(t.error);
  });
}
export const getJob = id => tx('readonly', s => s.get(`job:${id}`));
export async function putJob(id, job) {
  const keys = await tx('readonly', s => s.getAllKeys());
  for (const k of keys.filter(k => k.startsWith('job:'))) {
    const old = await tx('readonly', s => s.get(k));
    if (Date.now() - old.time > 3600e3) await tx('readwrite', s => s.delete(k));
  }
  await tx('readwrite', s => s.put({ ...job, time: Date.now() }, `job:${id}`));
}

// Subpasta dentro de Downloads: o navegador grava ali sem pedir permissão.
export const cleanFolder = text => String(text || '').split(/[\\/]+/)
  .map(p => p.replace(/[<>:"|?*~\x00-\x1f]/g, '').replace(/^[. ]+|[. ]+$/g, ''))
  .filter(Boolean).join('/') || 'mt.Midia';

export async function getPrefs() {
  const p = await chrome.storage.local.get(['mode', 'folder', 'youtubeEnabled']);
  return { mode: p.mode || 'ask', folder: cleanFolder(p.folder), youtubeEnabled: p.youtubeEnabled === true };
}
export const setPrefs = p => chrome.storage.local.set(p.folder === undefined ? p : { ...p, folder: cleanFolder(p.folder) });
