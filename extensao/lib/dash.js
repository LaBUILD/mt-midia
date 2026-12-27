import { fetchText } from './net.js';
import { DRM_MESSAGE, LIVE_MESSAGE } from './hls.js';

const kids = (el, name) => [...el.children].filter(c => c.localName === name);
const seconds = s => {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(s || '');
  return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
};
const range = s => (s ? s.split('-').map(Number) : null);

export async function loadDash(url) {
  const doc = new DOMParser().parseFromString(await fetchText(url), 'application/xml');
  const mpd = doc.documentElement;
  if (mpd.localName !== 'MPD') throw new Error('Manifesto DASH inválido.');
  if (mpd.getAttribute('type') === 'dynamic') throw new Error(LIVE_MESSAGE);
  if (doc.getElementsByTagNameNS('*', 'ContentProtection').length) throw new Error(DRM_MESSAGE);
  const periods = kids(mpd, 'Period');
  if (periods.length > 1) throw new Error('Este formato de vídeo (várias partes DASH) não é suportado.');
  const period = periods[0];
  const duration = seconds(period.getAttribute('duration') || mpd.getAttribute('mediaPresentationDuration'));
  const join = (base, el) => new URL(kids(el, 'BaseURL')[0]?.textContent.trim() || '', base).href;
  const video = [], audio = [];

  for (const set of kids(period, 'AdaptationSet')) {
    for (const rep of kids(set, 'Representation')) {
      const chain = [period, set, rep];
      const base = chain.reduce(join, join(url, mpd));
      const attr = n => rep.getAttribute(n) || set.getAttribute(n) || '';
      const type = `${attr('contentType')} ${attr('mimeType')}`;
      const isVideo = type.includes('video'), isAudio = type.includes('audio');
      if (!isVideo && !isAudio) continue;

      // SegmentTemplate/List podem herdar atributos dos níveis de cima.
      const merged = name => {
        const els = chain.flatMap(e => kids(e, name));
        if (!els.length) return null;
        return {
          get: a => els.map(e => e.getAttribute(a)).filter(v => v !== null).pop() ?? null,
          kids: n => els.map(e => kids(e, n)).filter(k => k.length).pop() || [],
        };
      };
      const tpl = merged('SegmentTemplate'), list = merged('SegmentList');
      let parts = [];
      if (tpl) {
        const timescale = Number(tpl.get('timescale')) || 1;
        const start = Number(tpl.get('startNumber') ?? 1);
        const fill = (s, number, time) => new URL(s.replace(/\$(RepresentationID|Number|Time|Bandwidth)?(?:%0(\d+)d)?\$/g, (_, k, pad) => {
          if (!k) return '$';
          const v = { RepresentationID: rep.getAttribute('id'), Number: number, Time: time, Bandwidth: rep.getAttribute('bandwidth') }[k];
          return pad ? String(v).padStart(Number(pad), '0') : v;
        }), base).href;
        if (tpl.get('initialization')) parts.push({ url: fill(tpl.get('initialization'), start, 0) });
        const timeline = tpl.kids('SegmentTimeline')[0];
        let number = start;
        if (timeline) {
          let t = 0;
          const entries = kids(timeline, 'S');
          entries.forEach((s, i) => {
            if (s.hasAttribute('t')) t = Number(s.getAttribute('t'));
            const d = Number(s.getAttribute('d'));
            let r = Number(s.getAttribute('r') || 0);
            if (r < 0) {
              const end = entries[i + 1]?.hasAttribute('t') ? Number(entries[i + 1].getAttribute('t')) : duration * timescale;
              r = Math.ceil((end - t) / d) - 1;
            }
            for (let k = 0; k <= r; k++, t += d) parts.push({ url: fill(tpl.get('media'), number++, t) });
          });
        } else {
          const count = Math.ceil(duration / (Number(tpl.get('duration')) / timescale) - 1e-6);
          for (let k = 0; k < count; k++) parts.push({ url: fill(tpl.get('media'), start + k, k * Number(tpl.get('duration'))) });
        }
      } else if (list) {
        const init = list.kids('Initialization')[0];
        if (init) parts.push({ url: new URL(init.getAttribute('sourceURL') || '', base).href, range: range(init.getAttribute('range')) });
        for (const s of list.kids('SegmentURL')) {
          parts.push({ url: new URL(s.getAttribute('media') || '', base).href, range: range(s.getAttribute('mediaRange')) });
        }
      } else {
        parts = [{ url: base }]; // um arquivo único
      }
      (isVideo ? video : audio).push({
        parts, height: Number(attr('height')) || 0, bitrate: Number(attr('bandwidth')) || 0,
        ext: attr('mimeType').includes('webm') ? 'webm' : 'mp4',
      });
    }
  }
  return { duration, video, audio };
}
