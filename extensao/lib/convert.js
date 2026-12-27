import { FFmpeg } from '../vendor/ffmpeg/index.js';
import { fetchParts } from './net.js';
import { loadHls, LIVE_MESSAGE } from './hls.js';

async function download(variant, which, onProgress) {
  if (variant.kind === 'file') {
    const url = which === 'audio' ? variant.audioUrl : variant.url;
    const ext = which === 'audio' ? 'm4a' : variant.ext;
    return { ext, data: await fetchParts([{ url }], onProgress) };
  }
  if (variant.kind === 'dash') {
    const rep = variant[which];
    return { ext: rep.ext, data: await fetchParts(rep.parts, onProgress) };
  }
  const list = await loadHls(which === 'audio' ? variant.audioUrl : variant.url);
  if (list.live) throw new Error(LIVE_MESSAGE);
  return { ext: list.ext, data: await fetchParts(list.parts, onProgress) };
}

export async function loadFfmpeg(setup) {
  const ffmpeg = new FFmpeg();
  setup?.(ffmpeg);
  await ffmpeg.load({
    coreURL: new URL('../vendor/core/ffmpeg-core.js', import.meta.url).href,
    wasmURL: new URL('../vendor/core/ffmpeg-core.wasm', import.meta.url).href,
  });
  return ffmpeg;
}

const hasAudioTrack = v => (v.kind === 'dash' ? !!v.audio : !!v.audioUrl);

export async function convert(variant, format, opts, status) {
  const separate = hasAudioTrack(variant);
  const needVideo = !(format === 'mp3' && separate);
  const needAudio = separate && (format === 'mp3' || format === 'mp4');

  const video = needVideo ? await download(variant, variant.kind === 'dash' ? 'video' : 'main', p => status('Baixando vídeo…', p)) : null;
  const audio = needAudio ? await download(variant, 'audio', p => status('Baixando áudio…', p)) : null;

  // MP4 que já vem pronto: salva sem tocar no arquivo.
  if (format === 'mp4' && variant.kind === 'file' && !audio && video.ext === 'mp4') {
    return new Blob([video.data], { type: 'video/mp4' });
  }

  status('Preparando o conversor…');
  const log = [];
  const ffmpeg = await loadFfmpeg(f => {
    f.on('log', ({ message }) => { log.push(message); if (log.length > 300) log.shift(); });
    f.on('progress', ({ progress }) => status('Convertendo…', progress >= 0 && progress <= 1 ? progress : undefined));
  });

  try {
    const names = [];
    let webm = false;
    for (const [i, track] of [video, audio].filter(Boolean).entries()) {
      const name = `in${i}.${track.ext}`;
      webm ||= track.ext === 'webm' || track.ext === 'ogv';
      await ffmpeg.writeFile(name, track.data); // o buffer é transferido para o worker
      names.push(name);
    }
    const out = `out.${format}`;
    const inputs = pre => names.flatMap(n => [...pre, '-i', n]);
    const maps = names.length > 1 ? ['-map', '0:v:0', '-map', '1:a:0'] : ['-map', '0:v:0', '-map', '0:a:0?'];
    const run = async args => {
      status('Convertendo…');
      return (await ffmpeg.exec(['-y', ...args, out])) === 0;
    };

    let ok;
    if (format === 'mp4') {
      ok = !webm && await run([...inputs([]), ...maps, '-c', 'copy', '-movflags', '+faststart']);
      // Codecs que não cabem num MP4 compatível: reconverte (mais lento).
      ok ||= await run([...inputs([]), ...maps, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '21', '-pix_fmt', 'yuv420p',
        '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart']);
    } else if (format === 'mp3') {
      ok = await run(['-i', names.at(-1), '-vn', '-c:a', 'libmp3lame', '-b:a', `${opts.bitrate}k`]);
      if (!ok) throw new Error('Não consegui extrair o áudio. Este vídeo provavelmente não tem som.');
    } else if (format === 'gif') {
      const scale = opts.width ? `scale='min(${opts.width},iw)':-1:flags=lanczos,` : '';
      ok = await run(['-ss', String(opts.start), '-t', String(opts.length), '-i', names[0], '-an',
        '-vf', `fps=${opts.fps},${scale}split[a][b];[a]palettegen[p];[b][p]paletteuse`, '-loop', '0']);
    } else {
      ok = await run(['-ss', String(opts.time), '-i', names[0], '-frames:v', '1', '-update', '1']);
    }
    if (!ok) throw new Error(`A conversão falhou.\n${log.slice(-4).join('\n')}`);
    const data = await ffmpeg.readFile(out).catch(() => null);
    if (!data?.length) throw new Error('Nada foi gerado. Verifique se o tempo escolhido está dentro do vídeo.');
    const mime = { mp4: 'video/mp4', mp3: 'audio/mpeg', gif: 'image/gif', png: 'image/png' }[format];
    return new Blob([data], { type: mime });
  } finally {
    ffmpeg.terminate();
  }
}
