"""Local native-messaging host for authorized, non-DRM YouTube media."""
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
import tempfile
from collections import deque
from urllib.parse import urlsplit, parse_qs

ROOT = Path(__file__).resolve().parent
FLAGS = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


def send(message):
    raw = json.dumps(message, ensure_ascii=False).encode('utf-8')
    sys.stdout.buffer.write(struct.pack('<I', len(raw)) + raw)
    sys.stdout.buffer.flush()


def receive():
    header = sys.stdin.buffer.read(4)
    if not header:
        return None
    if len(header) != 4:
        raise ValueError('Mensagem incompleta.')
    size, = struct.unpack('<I', header)
    if not 0 < size <= 65536:
        raise ValueError('Mensagem inválida.')
    raw = sys.stdin.buffer.read(size)
    if len(raw) != size:
        raise ValueError('Mensagem incompleta.')
    return json.loads(raw)


def progress(text, value=None):
    message = {'type': 'progress', 'text': text}
    if value is not None:
        message['progress'] = max(0, min(1, value))
    send(message)


def tool(name):
    # The setup records absolute paths so an already-open browser need not refresh PATH.
    config = ROOT / 'tools.json'
    if config.is_file():
        try:
            saved = json.loads(config.read_text(encoding='utf-8')).get(name)
            if saved and Path(saved).is_file():
                return saved
        except (OSError, ValueError, TypeError):
            pass
    exe = name + ('.exe' if os.name == 'nt' else '')
    local = ROOT / 'bin' / exe
    if local.is_file():
        return str(local)
    found = shutil.which(exe)
    if not found and os.name == 'nt':
        candidates = [Path(os.environ.get('LOCALAPPDATA', '')) / 'Microsoft' / 'WinGet' / 'Links' / exe,
                      Path(os.environ.get('LOCALAPPDATA', '')) / 'Microsoft' / 'WinGet' / 'Packages']
        if candidates[0].is_file():
            found = str(candidates[0])
        elif candidates[1].is_dir():
            prefixes = {'yt-dlp': 'yt-dlp.yt-dlp_', 'ffmpeg': 'Gyan.FFmpeg_', 'ffprobe': 'Gyan.FFmpeg_', 'deno': 'DenoLand.Deno_'}
            for folder in candidates[1].glob(prefixes.get(name, 'not-found_') + '*'):
                found = next((str(p) for p in folder.rglob(exe) if p.is_file()), None)
                if found:
                    break
    if not found:
        raise RuntimeError(f'{name} não encontrado. Instale as dependências indicadas no README e reabra o navegador.')
    return found


def canonical(raw):
    u = urlsplit(raw)
    if u.scheme != 'https' or u.netloc not in ('www.youtube.com', 'youtube.com') or u.path != '/watch':
        raise ValueError('Endereço do YouTube inválido.')
    video = parse_qs(u.query).get('v', [''])[0]
    if not re.fullmatch(r'[A-Za-z0-9_-]{11}', video):
        raise ValueError('Identificador de vídeo inválido.')
    return 'https://www.youtube.com/watch?v=' + video


def base_command():
    deno = tool('deno')
    ffmpeg = tool('ffmpeg')
    tool('ffprobe')
    return [tool('yt-dlp'), '--ignore-config', '--no-playlist', '--no-cache-dir',
            '--no-color', '--no-allow-unplayable-formats', '--no-cookies',
            '--no-cookies-from-browser', '--js-runtimes', 'deno:' + deno,
            '--ffmpeg-location', str(Path(ffmpeg).parent), '--socket-timeout', '30']


def collect(args, timeout=180):
    proc = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          encoding='utf-8', errors='replace', timeout=timeout, creationflags=FLAGS)
    if proc.returncode:
        raise RuntimeError((proc.stderr.strip() or proc.stdout.strip() or 'Falha no auxiliar.')[-1800:])
    return proc.stdout


def get_info(url):
    progress('Consultando qualidades disponíveis…')
    data = json.loads(collect(base_command() + ['--skip-download', '--dump-single-json', '--', url]))
    if data.get('is_live') or data.get('live_status') in ('is_live', 'is_upcoming', 'post_live'):
        raise RuntimeError('Transmissões ao vivo não são suportadas.')
    if data.get('has_drm') is True or data.get('availability') in ('premium_only', 'subscriber_only', 'needs_auth', 'private'):
        raise RuntimeError('Conteúdo protegido ou que exige acesso especial não é suportado.')
    formats = [f for f in data.get('formats', []) if not f.get('has_drm')]
    heights = sorted({int(f['height']) for f in formats if f.get('height') and f.get('vcodec') not in (None, 'none')}, reverse=True)
    if not heights:
        raise RuntimeError('Nenhuma qualidade de vídeo disponível sem proteção.')
    return {'title': str(data.get('title') or 'Vídeo')[:300], 'duration': data.get('duration'), 'heights': heights}


def safe_component(s):
    s = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', str(s)).strip(' .')[:100].rstrip(' .')
    if not s or s.split('.')[0].upper() in {'CON', 'PRN', 'AUX', 'NUL', *(f'COM{i}' for i in range(1, 10)), *(f'LPT{i}' for i in range(1, 10))}:
        return 'video_' + s
    return s


def downloads_dir():
    if os.name == 'nt':
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders') as k:
                value, _ = winreg.QueryValueEx(k, '{374DE290-123F-4565-9164-39C4925E467B}')
                return Path(os.path.expandvars(value))
        except OSError:
            pass
    return Path.home() / 'Downloads'


def destination(msg, fmt):
    stem = safe_component(Path(str(msg.get('name', 'video'))).stem)
    name = stem + '.' + fmt
    if msg.get('mode') == 'folder':
        pieces = [safe_component(p) for p in re.split(r'[/\\]', str(msg.get('folder', 'mt.Midia'))) if p.strip(' .')]
        directory = downloads_dir().joinpath(*(pieces or ['mt.Midia']))
        directory.mkdir(parents=True, exist_ok=True)
        dest = directory / name
        n = 1
        while dest.exists():
            dest = directory / f'{stem} ({n}).{fmt}'
            n += 1
        return dest
    if msg.get('mode') != 'ask':
        raise ValueError('Modo de salvamento inválido.')
    import tkinter as tk
    from tkinter import filedialog
    root = tk.Tk()
    root.withdraw()
    root.attributes('-topmost', True)
    try:
        path = filedialog.asksaveasfilename(parent=root, title='Salvar mídia — mt.Midia', initialfile=name,
                                           initialdir=str(downloads_dir()), defaultextension='.' + fmt,
                                           filetypes=[(fmt.upper(), '*.' + fmt)])
    finally:
        root.destroy()
    if not path:
        raise RuntimeError('Salvamento cancelado.')
    dest = Path(path)
    if dest.suffix.lower() != '.' + fmt:
        raise ValueError('Escolha a extensão .' + fmt + ' para o arquivo.')
    return dest


def recent_files():
    try:
        data = json.loads((ROOT / 'recent.json').read_text(encoding='utf-8'))
        return [x for x in data if isinstance(x, str)]
    except (OSError, ValueError, TypeError):
        return []


def remember(path):
    try:
        items = [x for x in recent_files() if x != str(path)] + [str(path)]
        (ROOT / 'recent.json').write_text(json.dumps(items[-50:]), encoding='utf-8')
    except OSError:
        pass  # o download já foi salvo


def reveal(raw):
    # Só abre arquivos salvos por este auxiliar; nunca executa o arquivo.
    if raw not in recent_files():
        raise ValueError('Arquivo não reconhecido.')
    path = Path(raw)
    if not path.is_file():
        raise RuntimeError('O arquivo foi movido ou apagado.')
    if os.name != 'nt':
        raise RuntimeError('Abrir a pasta só é suportado no Windows.')
    subprocess.Popen(['explorer.exe', '/select,', str(path)])
    return {'opened': True}


def run_live(args, stage):
    log = deque(maxlen=15)
    with subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          text=True, encoding='utf-8', errors='replace', creationflags=FLAGS) as proc:
        try:
            for line in proc.stdout:
                line = line.strip()
                log.append(line)
                m = re.search(r'MT_PROGRESS:\s*([\d.]+)%', line)
                if m:
                    progress(stage, float(m.group(1)) / 100)
                elif '[Merger]' in line:
                    progress('Unindo áudio e vídeo…')
            if proc.wait():
                raise RuntimeError(('\n'.join(log) or stage + ' falhou.')[-1800:])
        except BaseException:
            if proc.poll() is None:
                proc.kill()
            raise


def number(opts, name, default, low, high):
    try:
        v = float(opts.get(name, default))
    except (TypeError, ValueError):
        v = default
    return max(low, min(high, v))


def conversion_args(src, out, fmt, opts):
    cmd = [tool('ffmpeg'), '-nostdin', '-hide_banner', '-loglevel', 'error', '-y']
    if fmt == 'mp4':
        data = json.loads(collect([tool('ffprobe'), '-v', 'error', '-show_streams', '-of', 'json', str(src)]))
        streams = data['streams']
        video = next((s for s in streams if s['codec_type'] == 'video'), {})
        audio = next((s for s in streams if s['codec_type'] == 'audio'), {})
        v = ['-c:v', 'copy'] if video.get('codec_name') == 'h264' and video.get('pix_fmt') == 'yuv420p' else ['-c:v', 'libx264', '-preset', 'fast', '-crf', '21', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2']
        a = ['-c:a', 'copy'] if audio.get('codec_name') == 'aac' else ['-c:a', 'aac', '-b:a', '192k']
        cmd += ['-i', str(src), '-map', '0:v:0', '-map', '0:a:0?', *v, *a, '-movflags', '+faststart']
    elif fmt == 'mp3':
        bitrate = int(number(opts, 'bitrate', 192, 128, 320))
        cmd += ['-i', str(src), '-vn', '-c:a', 'libmp3lame', '-b:a', f'{bitrate}k']
    elif fmt == 'gif':
        start = number(opts, 'start', 0, 0, 864000)
        length = number(opts, 'length', 6, .5, 60)
        fps = int(number(opts, 'fps', 12, 1, 30))
        width = int(number(opts, 'width', 480, 0, 1920))
        scale = f"scale='min({width},iw)':-1:flags=lanczos," if width else ''
        cmd += ['-ss', str(start), '-t', str(length), '-i', str(src), '-an', '-filter_complex_threads', '1', '-vf', f'fps={fps},{scale}split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0']
    else:
        time = number(opts, 'time', 0, 0, 864000)
        cmd += ['-ss', str(time), '-i', str(src), '-frames:v', '1', '-update', '1']
    return cmd + [str(out)]


def download(msg, url):
    fmt = msg.get('format')
    if fmt not in ('mp4', 'mp3', 'gif', 'png'):
        raise ValueError('Formato inválido.')
    height = int(msg.get('height') or 0)
    if not 1 <= height <= 10000:
        raise ValueError('Qualidade inválida.')
    opts = msg.get('opts') or {}
    if not isinstance(opts, dict):
        raise ValueError('Opções inválidas.')
    info = get_info(url)  # revalida antes do download, inclusive DRM e transmissões
    if height not in info['heights']:
        raise RuntimeError('A qualidade escolhida não está mais disponível. Reabra a janela.')
    dest = destination(msg, fmt)
    # Arquivo temporário fora da pasta final, sem expor downloads incompletos.
    with tempfile.TemporaryDirectory(prefix='mtmidia-') as tmp:
        tmp = Path(tmp)
        if fmt == 'mp3':
            selector = 'ba/b'
        elif fmt in ('png', 'gif'):
            selector = f'bv[height={height}]/b[height={height}]'
        else:
            selector = f'bv[height={height}][vcodec^=avc1]+ba[acodec^=mp4a]/b[height={height}][ext=mp4]/bv[height={height}]+ba/b[height={height}]/bv[height={height}]'
        progress('Baixando mídia…', 0)
        run_live(base_command() + ['--newline', '--progress', '--progress-template', 'download:MT_PROGRESS:%(progress._percent_str)s',
                 '-f', selector, '--merge-output-format', 'mkv', '-o', str(tmp / 'source.%(ext)s'), '--', url], 'Baixando mídia…')
        sources = [p for p in tmp.glob('source.*') if p.is_file() and p.suffix not in ('.part', '.ytdl')]
        if len(sources) != 1:
            raise RuntimeError('Não foi possível localizar um único arquivo de mídia completo.')
        out = tmp / ('final.' + fmt)
        progress('Convertendo…')
        run_live(conversion_args(sources[0], out, fmt, opts), 'Conversão')
        if not out.is_file() or not out.stat().st_size:
            raise RuntimeError('Nada foi gerado. Confira o tempo escolhido.')
        # Grava temporário ao lado do destino, depois troca de forma atômica.
        fd, partial = tempfile.mkstemp(prefix='.mtmidia-', suffix='.part', dir=dest.parent)
        os.close(fd)
        try:
            shutil.copyfile(out, partial)
            if msg.get('mode') == 'folder' and dest.exists():
                raise RuntimeError('O arquivo de destino passou a existir. Tente novamente.')
            os.replace(partial, dest)
        finally:
            if os.path.exists(partial):
                os.unlink(partial)
    remember(dest)
    return {'path': str(dest)}


def main():
    if os.name == 'nt':
        import msvcrt
        msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
        msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)
    try:
        msg = receive()
        if msg is None:
            return
        action = msg.get('action')
        if action == 'ping':
            result = {'version': '3.3.0', 'tools': {name: tool(name) for name in ('yt-dlp', 'deno', 'ffmpeg', 'ffprobe')}}
        elif action == 'info':
            result = get_info(canonical(msg.get('url', '')))
        elif action == 'download':
            result = download(msg, canonical(msg.get('url', '')))
        elif action == 'reveal':
            result = reveal(str(msg.get('path', '')))
        else:
            raise ValueError('Ação inválida.')
        send({'type': 'result', 'data': result})
    except Exception as e:
        send({'type': 'error', 'message': str(e)[:2000]})


def register(extension_id):
    if os.name != 'nt' or not re.fullmatch(r'[a-p]{32}', extension_id):
        raise ValueError('ID ou sistema inválido.')
    import winreg
    name = 'com.mtmidia.helper'
    keys = [r'Software\Google\Chrome\NativeMessagingHosts' + '\\' + name,
            r'Software\Microsoft\Edge\NativeMessagingHosts' + '\\' + name]
    names = ('yt-dlp', 'deno', 'ffmpeg', 'ffprobe')
    (ROOT / 'tools.json').write_text(json.dumps({n: tool(n) for n in names}), encoding='utf-8')
    launcher = ROOT / 'host.bat'
    executable = str(Path(sys.executable).resolve()).replace('%', '%%')
    launcher.write_text('@echo off\nsetlocal DisableDelayedExpansion\n"' + executable + '" -u "%~dp0host.py"\n', encoding='utf-8')
    manifest = ROOT / 'native-host.json'
    origins = {'chrome-extension://' + extension_id + '/'}
    # Keep previously authorized IDs for this same helper, if any.
    for key in keys:
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key) as k:
                previous = Path(winreg.QueryValueEx(k, '')[0])
            data = json.loads(previous.read_text(encoding='utf-8-sig'))
            if data.get('name') == name:
                origins.update(o for o in data.get('allowed_origins', []) if isinstance(o, str) and re.fullmatch(r'chrome-extension://[a-p]{32}/', o))
        except (OSError, ValueError, TypeError):
            pass
    manifest.write_text(json.dumps({'name': name, 'description': 'mt.Midia local helper', 'path': str(launcher), 'type': 'stdio', 'allowed_origins': sorted(origins)}, indent=2), encoding='utf-8')
    for key in keys:
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key) as k:
            winreg.SetValueEx(k, '', 0, winreg.REG_SZ, str(manifest))
    print('Auxiliar registrado no Chrome e Edge.')


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--find-tool':
        if sys.argv[2] not in ('yt-dlp', 'deno', 'ffmpeg', 'ffprobe'):
            sys.exit(1)
        print(tool(sys.argv[2]))
    elif len(sys.argv) == 3 and sys.argv[1] == '--register':
        register(sys.argv[2])
    else:
        main()
