# Componentes de terceiros

O código da mt.Midia é GPL-3.0-only. Os componentes abaixo mantêm as próprias licenças.

## Incluídos em `extensao/vendor`

| Componente | Versão | Licença |
| --- | --- | --- |
| [@ffmpeg/ffmpeg](https://github.com/ffmpegwasm/ffmpeg.wasm) (`vendor/ffmpeg`) | 0.12.15 | MIT |
| [@ffmpeg/core](https://github.com/ffmpegwasm/ffmpeg.wasm) (`vendor/core`) | 0.12.10 | GPL-2.0-or-later |

Os arquivos do núcleo e os principais do `@ffmpeg/ffmpeg` foram conferidos por SHA-256 com os pacotes publicados no npm. Não foram modificados.

### Código-fonte do núcleo

O `ffmpeg-core.wasm` é o FFmpeg n5.1.4 compilado para WebAssembly com `--enable-gpl`, incluindo x264, x265, libvpx, LAME, Ogg, Theora, Opus, Vorbis, zlib, libwebp, FreeType, FriBidi, HarfBuzz, libass e zimg. O código-fonte correspondente e as instruções de compilação estão na versão [v12.15 do ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v12.15): o `Dockerfile` indica o repositório e a versão de cada biblioteca. O texto da GPL está em [LICENSE](LICENSE).

### Licença do @ffmpeg/ffmpeg

```text
MIT License

Copyright (c) 2019 Jerome Wu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Instalados no computador do usuário (não redistribuídos)

Só para o suporte opcional ao YouTube, pelo WinGet: [Python](https://www.python.org), [yt-dlp](https://github.com/yt-dlp/yt-dlp), [FFmpeg](https://ffmpeg.org) e [Deno](https://deno.com), cada um com a sua licença.

## Marcas

YouTube, X, Instagram, Facebook e outras marcas pertencem aos respectivos donos e são citadas só para indicar onde a extensão funciona.
