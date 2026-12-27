/* Imagens e GIFs (WEBP, JFIF, JPG, PNG, AVIF, GIF, SVG…): salvar como PNG ou GIF. */
import { fetchOk } from './net.js';
import { loadFfmpeg } from './convert.js';

const MAX_PIXELS = 40e6;          // por quadro
const MAX_ANIMATION = 400e6;      // soma dos quadros de uma animação
const MAX_FRAMES = 1000;

// O tipo é lido do próprio arquivo: servidores e extensões (.jfif) nem sempre dizem a verdade.
export function sniff(bytes) {
  const text = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
  if (text(0, 4) === 'GIF8') return 'image/gif';
  if (bytes[0] === 0x89 && text(1, 4) === 'PNG') return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  if (text(4, 8) === 'ftyp' && /avi[fs]/.test(text(8, 32))) return 'image/avif';
  if (text(0, 2) === 'BM') return 'image/bmp';
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return 'image/x-icon';
  if (/<svg[\s>]/i.test(new TextDecoder().decode(bytes.subarray(0, 4000)))) return 'image/svg+xml';
  return '';
}

// Endereços de versões maiores que alguns sites publicam.
export function largerVersions(url) {
  try {
    const u = new URL(url);
    if (u.hostname === 'pbs.twimg.com' && u.pathname.startsWith('/media/')) {
      const ext = u.pathname.match(/\.(jpg|png|webp)$/)?.[1];
      const format = u.searchParams.get('format') || ext || 'jpg';
      u.pathname = u.pathname.replace(/\.(jpg|png|webp)(:\w+)?$/, '');
      u.search = `?format=${format === 'webp' ? 'jpg' : format}&name=orig`;
      return [u.href];
    }
    if (u.hostname === 'i.pinimg.com' && /^\/\d+x\d*\//.test(u.pathname)) {
      u.pathname = u.pathname.replace(/^\/\d+x\d*\//, '/originals/');
      return [u.href];
    }
  } catch {}
  return [];
}

const svgSize = bytes => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/svg+xml' }));
  const img = new Image();
  img.onload = () => resolve({ img, width: img.naturalWidth || 1024, height: img.naturalHeight || 1024 });
  img.onerror = () => reject(new Error('Não consegui ler esta imagem SVG.'));
  img.src = url;
});

async function decoderFor(bytes, type) {
  const decoder = new ImageDecoder({ data: bytes.slice(), type });
  await decoder.tracks.ready;
  await decoder.completed;
  return decoder;
}

export async function readImage(url) {
  const bytes = new Uint8Array(await (await fetchOk(url)).arrayBuffer());
  const type = sniff(bytes);
  if (!type) throw new Error('O endereço não devolveu uma imagem.');
  const image = { url, bytes, type, frames: 1 };
  if (type === 'image/svg+xml') {
    const s = await svgSize(bytes);
    return { ...image, width: s.width, height: s.height };
  }
  if (globalThis.ImageDecoder && await ImageDecoder.isTypeSupported(type)) {
    const decoder = await decoderFor(bytes, type);
    image.frames = decoder.tracks.selectedTrack?.frameCount || 1;
    const { image: frame } = await decoder.decode({ frameIndex: 0 });
    image.width = frame.displayWidth; image.height = frame.displayHeight;
    frame.close(); decoder.close();
  } else {
    const bitmap = await createImageBitmap(new Blob([bytes], { type }));
    image.width = bitmap.width; image.height = bitmap.height;
    bitmap.close();
  }
  return image;
}

// Baixa as versões conhecidas e devolve as de tamanhos diferentes, da maior para a menor.
export async function imageVariants(urls) {
  let failure = null;
  const list = await Promise.all([...new Set(urls)].slice(0, 5).map(u => readImage(u).catch(e => { failure = e; return null; })));
  const seen = new Set();
  const out = list.filter(Boolean)
    .sort((a, b) => b.width * b.height - a.width * a.height || b.bytes.length - a.bytes.length)
    .filter(v => !seen.has(`${v.width}x${v.height}`) && seen.add(`${v.width}x${v.height}`));
  if (!out.length) throw failure || new Error('Não consegui baixar esta imagem.');
  return out;
}

const canvasPng = async (source, width, height) => {
  if (width * height > MAX_PIXELS) throw new Error('Imagem grande demais para converter no navegador.');
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d').drawImage(source, 0, 0, width, height);
  return canvas.convertToBlob({ type: 'image/png' });
};

async function stillPng(image) {
  if (image.type === 'image/svg+xml') return canvasPng((await svgSize(image.bytes)).img, image.width, image.height);
  const bitmap = await createImageBitmap(new Blob([image.bytes], { type: image.type }));
  try { return await canvasPng(bitmap, bitmap.width, bitmap.height); } finally { bitmap.close(); }
}

// PNG: numa animação, o quadro que aparece no instante pedido.
export async function toPng(image, time = 0) {
  if (image.frames > 1) {
    const decoder = await decoderFor(image.bytes, image.type);
    try {
      let elapsed = 0;
      for (let i = 0; i < image.frames; i++) {
        const { image: frame } = await decoder.decode({ frameIndex: i });
        elapsed += (frame.duration || 100000) / 1e6;
        if (elapsed > time || i === image.frames - 1) {
          try { return await canvasPng(frame, frame.displayWidth, frame.displayHeight); } finally { frame.close(); }
        }
        frame.close();
      }
    } finally { decoder.close(); }
  }
  if (image.type === 'image/png') return new Blob([image.bytes], { type: 'image/png' });
  return stillPng(image);
}

export async function toGif(image, status) {
  if (image.type === 'image/gif') return new Blob([image.bytes], { type: 'image/gif' }); // o arquivo original, intacto
  const animated = image.frames > 1;
  if (animated && (image.frames > MAX_FRAMES || image.frames * image.width * image.height > MAX_ANIMATION)) {
    throw new Error('Animação grande demais para converter no navegador.');
  }
  status('Preparando o conversor…');
  const ffmpeg = await loadFfmpeg();
  try {
    let input, extra = [];
    if (animated) {
      const decoder = await decoderFor(image.bytes, image.type);
      const lines = ['ffconcat version 1.0'];
      let last = 0.1;
      for (let i = 0; i < image.frames; i++) {
        const { image: frame } = await decoder.decode({ frameIndex: i });
        // Como os navegadores: quadro sem duração (ou quase zero) vale 0,1 s.
        last = frame.duration > 10000 ? frame.duration / 1e6 : 0.1;
        const png = await canvasPng(frame, frame.displayWidth, frame.displayHeight);
        frame.close();
        const name = `f${String(i).padStart(5, '0')}.png`;
        await ffmpeg.writeFile(name, new Uint8Array(await png.arrayBuffer()));
        // A base de tempo de 1/100 s guarda a duração de cada quadro como o GIF a grava.
        lines.push(`file ${name}`, 'option framerate 100', `duration ${last.toFixed(6)}`);
        status('Preparando os quadros…', (i + 1) / image.frames);
      }
      decoder.close();
      await ffmpeg.writeFile('frames.txt', new TextEncoder().encode(lines.join('\n')));
      input = ['-f', 'concat', '-safe', '0', '-i', 'frames.txt'];
      extra = ['-fps_mode', 'passthrough', '-gifflags', '-offsetting-transdiff', '-final_delay', String(Math.round(last * 100)), '-loop', '0'];
    } else {
      await ffmpeg.writeFile('in.png', new Uint8Array(await (await stillPng(image)).arrayBuffer()));
      input = ['-i', 'in.png'];
    }
    status('Convertendo…');
    const code = await ffmpeg.exec(['-y', ...input, '-vf', 'split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse=alpha_threshold=128', ...extra, 'out.gif']);
    const data = code === 0 && await ffmpeg.readFile('out.gif').catch(() => null);
    if (!data?.length) throw new Error('Não consegui converter esta imagem para GIF.');
    return new Blob([data], { type: 'image/gif' });
  } finally {
    ffmpeg.terminate();
  }
}
