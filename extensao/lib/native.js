const HOST = 'com.mtmidia.helper';
const setup = 'Abra as opções da mt.Midia para ativar ou reparar o suporte ao YouTube.';
export function nativeRequest(request, onProgress) {
  return new Promise((resolve, reject) => {
    let done = false, port, timer;
    const finish = (err, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { port?.disconnect(); } catch {}
      err ? reject(new Error(err)) : resolve(value);
    };
    try {
      port = chrome.runtime.connectNative(HOST);
      port.onMessage.addListener(msg => {
        if (msg.type === 'progress') onProgress?.(msg.text, msg.progress);
        else if (msg.type === 'result') finish(null, msg.data);
        else if (msg.type === 'error') finish(msg.message);
      });
      port.onDisconnect.addListener(() => {
        const reason = chrome.runtime.lastError?.message || '';
        finish(/not found|not registered|forbidden|access|não encontr|not allowed/i.test(reason) ? setup : `Auxiliar desconectado. ${reason} ${setup}`);
      });
      if (request.action === 'ping') timer = setTimeout(() => finish('Auxiliar não respondeu.'), 4500);
      port.postMessage(request);
    } catch (e) { finish(`${setup} (${e.message})`); }
  });
}
export async function youtubeSources(clicked, status) {
  const { youtubeEnabled } = await chrome.storage.local.get('youtubeEnabled');
  if (youtubeEnabled !== true) throw new Error('Suporte ao YouTube desativado. Ative nas opções da extensão.');
  if (!clicked.page) throw new Error('Abra a página do vídeo ou Short antes de baixar.');
  const info = await nativeRequest({ action: 'info', url: clicked.page }, status);
  return [{ name: info.title, duration: info.duration, match: true,
    variants: info.heights.map(height => ({ kind: 'native', height, label: `${height}p`, url: clicked.page })) }];
}
