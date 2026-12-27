import importlib.util
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('host', ROOT / 'extensao' / 'setup' / 'host.py')
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)
URL = 'https://www.youtube.com/watch?v=Abc_123-xyZ'


class HostTest(unittest.TestCase):
    def test_url(self):
        self.assertEqual(host.canonical(URL + '&list=unwanted'), URL)
        for raw in ['https://www.youtube.com.evil/watch?v=Abc_123-xyZ', 'file:///tmp/x', 'https://www.youtube.com/watch?v=x']:
            with self.assertRaises(ValueError):
                host.canonical(raw)

    def test_protocol(self):
        raw = json.dumps({'action': 'info', 'url': 'https://example.org'}).encode()
        proc = subprocess.run([sys.executable, str(ROOT / 'extensao' / 'setup' / 'host.py')], input=struct.pack('<I', len(raw)) + raw, capture_output=True, check=True)
        size = struct.unpack('<I', proc.stdout[:4])[0]
        self.assertEqual(size, len(proc.stdout[4:]))
        self.assertEqual(json.loads(proc.stdout[4:])['type'], 'error')

    def test_reveal(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(host, 'ROOT', Path(tmp)):
            saved = Path(tmp) / 'a b.mp4'
            saved.write_bytes(b'x')
            with self.assertRaises(ValueError):
                host.reveal(str(saved))  # não foi salvo pelo auxiliar
            host.remember(saved)
            with patch.object(host.os, 'name', 'nt'), patch.object(host, 'Path', type(saved)), patch.object(host.subprocess, 'Popen') as popen:
                self.assertTrue(host.reveal(str(saved))['opened'])
                self.assertEqual(popen.call_args[0][0], ['explorer.exe', '/select,', str(saved)])

    def test_metadata(self):
        fake = {'title': 'Teste', 'duration': 3, 'formats': [{'height': 720, 'vcodec': 'avc1'}, {'height': 1080, 'vcodec': 'vp9'}, {'height': 2160, 'vcodec': 'vp9', 'has_drm': True}]}
        with patch.object(host, 'base_command', return_value=['fake']), patch.object(host, 'collect', return_value=json.dumps(fake)), patch.object(host, 'progress'):
            self.assertEqual(host.get_info(URL)['heights'], [1080, 720])
        for prop in ['is_live', 'has_drm']:
            with patch.object(host, 'base_command', return_value=['fake']), patch.object(host, 'collect', return_value=json.dumps({**fake, prop: True})), patch.object(host, 'progress'):
                with self.assertRaises(RuntimeError):
                    host.get_info(URL)

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'ffmpeg required')
    def test_four_formats(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sample = root / 'test.mp4'
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=160x90:rate=12','-f','lavfi','-i','sine=frequency=440','-t','2','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',str(sample)], check=True)
            for fmt in ('mp4', 'mp3', 'gif', 'png'):
                with self.subTest(fmt=fmt):
                    dest = root / ('output.' + fmt)
                    def fake_download(args, stage):
                        if args[0] == 'fake-yt-dlp':
                            template = args[args.index('-o') + 1]
                            shutil.copyfile(sample, template.replace('%(ext)s', 'mp4'))
                        else:
                            subprocess.run(args, check=True, capture_output=True)
                    with patch.object(host, 'base_command', return_value=['fake-yt-dlp']), patch.object(host, 'get_info', return_value={'heights':[90]}), patch.object(host, 'destination', return_value=dest), patch.object(host, 'remember'), patch.object(host, 'progress'), patch.object(host, 'run_live', side_effect=fake_download):
                        result = host.download({'format':fmt,'height':90,'mode':'folder','opts':{'length':1,'time':.5}}, URL)
                        self.assertEqual(result['path'], str(dest))
                        self.assertGreater(dest.stat().st_size, 0)
                        streams = json.loads(host.collect(['ffprobe','-v','error','-show_streams','-of','json',str(dest)]))['streams']
                        self.assertTrue(streams)
                        if fmt == 'mp4':
                            self.assertEqual({s['codec_type'] for s in streams}, {'video','audio'})
                        if fmt == 'mp3':
                            self.assertEqual(streams[0]['codec_name'], 'mp3')
                        if fmt in ('gif','png'):
                            self.assertEqual(streams[0]['codec_name'], fmt)

if __name__ == '__main__':
    unittest.main(verbosity=2)
