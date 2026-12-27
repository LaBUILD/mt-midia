# mt.Midia

Extensão de navegador para salvar vídeos e imagens das páginas em MP4, MP3, GIF ou PNG. Gratuita e de código aberto. Desenvolvida por **La.BUILD**.

| | |
| --- | --- |
| ![Janela Baixar vídeo com formato, qualidade, nome e local](docs/screenshots/01-baixar-video.png) | ![Opções de GIF: início, duração, largura e quadros por segundo](docs/screenshots/04-gif.png) |

*Imagens feitas em uma página de demonstração, com mídia fictícia.*

## Por que existe

Veio da vontade de baixar qualquer mídia do navegador para ajudar na criação e edição de conteúdo.

> **Use só com mídia sua ou que você tenha autorização para baixar.** Respeite os direitos autorais e os termos de cada site. Não há suporte a DRM, conteúdo privado do YouTube nem transmissões ao vivo.

## O que ela faz

- **Vídeos:** MP4 na resolução que o site oferece, MP3 em 128, 192 ou 320 kbps, GIF com início, duração e tamanho, ou PNG de um quadro.
- **Imagens:** salva WEBP, AVIF, JPG, SVG e outras em PNG, ou em GIF mantendo a animação. Oferece a versão maior quando o site publica uma.
- **X, Instagram e Facebook:** identifica a publicação do vídeo clicado.
- **Outros sites:** MP4, WebM e parte das transmissões HLS e DASH sem criptografia. A cobertura não é universal.
- **YouTube:** opcional e desligado por padrão. Precisa de um auxiliar no Windows.

A conversão acontece no seu computador.

## Instalação

Funciona no Chrome, Edge, Brave e Opera atualizados. Não está nas lojas de extensões: a instalação é manual.

1. Nesta página, clique em **Code → Download ZIP** e extraia em uma pasta que você não vá apagar.
2. Abra `chrome://extensions` (no Edge, `edge://extensions`) e ligue o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** (no Edge, **Carregar sem pacote**) e escolha a pasta `extensao`.
4. Recarregue as abas que já estavam abertas.

**Atualizar:** substitua os arquivos da pasta e clique em recarregar na página de extensões.

## Uso

- **Botão direito** no vídeo ou na imagem → **mt.Midia**.
- **Ícone da extensão:** lista os vídeos e as imagens da página.

Mantenha a janela aberta até terminar. Em **Onde salvar**, escolha perguntar toda vez ou usar uma pasta dentro de Downloads.

| | |
| --- | --- |
| ![Lista de vídeos da página](docs/screenshots/02-videos.png) | ![Lista de imagens da página](docs/screenshots/03-imagens.png) |

### YouTube (opcional, só no Windows)

1. Nas opções da extensão, clique em **Ativar suporte ao YouTube** e permita a comunicação com o auxiliar.
2. Abra o `mt.Midia-Configurar-YouTube.cmd`, salvo em Downloads, e confirme. Ele instala pelo WinGet só o que faltar: Python 3.10+, yt-dlp, FFmpeg e Deno.
3. Volte às opções: a extensão detecta o auxiliar sozinha.

Se o YouTube parar de funcionar, atualize o yt-dlp:

```powershell
winget upgrade --id yt-dlp.yt-dlp -e
```

**Remover:** desative nas opções e execute `REMOVER-AUXILIAR.bat`. Os programas instalados pelo WinGet são desinstalados à parte, pelo Windows.

![Opções da extensão](docs/screenshots/05-opcoes.png)

## Privacidade

Não tem servidor próprio, conta, anúncios nem telemetria. Para achar o arquivo, faz pedidos ao site em que você está, aos servidores de mídia dele e, no X, ao serviço de incorporação dele (`cdn.syndication.twimg.com`). No Instagram e no Facebook, esses pedidos usam a sessão já aberta no navegador. O auxiliar do YouTube não usa seus cookies.

A extensão pede acesso a todos os sites porque precisa ver quais mídias cada página carrega. Essa lista fica só no navegador e some ao fechar a aba. Os pedidos de download também ficam nele; os com mais de uma hora são apagados quando você faz outro.

| Permissão | Para quê |
| --- | --- |
| Todos os sites, `webRequest`, `scripting` | encontrar a mídia da página |
| `declarativeNetRequestWithHostAccess` | baixar de servidores que exigem a página de origem |
| `contextMenus`, `downloads`, `storage` | menu do botão direito, salvar arquivos e guardar preferências |
| `nativeMessaging` (opcional) | falar com o auxiliar do YouTube |

O auxiliar guarda em `%LOCALAPPDATA%\mt.Midia\helper` os caminhos dos últimos 50 arquivos salvos por ele, para o botão **Abrir pasta**.

## Limitações

- No navegador, o limite é de cerca de 1,5 GB por arquivo, conforme a memória.
- Os sites mudam com frequência, e algum pode deixar de funcionar até ser ajustado.

## Desenvolvimento

Não há etapa de compilação: a pasta `extensao` é a extensão. Testes do auxiliar (o de conversão precisa do FFmpeg):

```powershell
python tests\test_host.py
```

| Caminho | Conteúdo |
| --- | --- |
| `extensao\content.js` | descobre o vídeo ou a imagem clicada |
| `extensao\lib` | sites, HLS, DASH, imagens, conversão |
| `extensao\setup` | auxiliar do YouTube e instalador |
| `extensao\vendor` | ffmpeg.wasm |

## In English

mt.Midia is a browser extension that saves videos and images from web pages as MP4, MP3, GIF or PNG, converting them locally. YouTube support is optional and needs a Windows helper. Only download media you own or have permission to use. The interface is in Portuguese.

## Contribuir

Problemas e ideias são bem-vindos nas issues. Não inclua dados pessoais nem conteúdo de outras pessoas em textos e capturas. Contribuições são aceitas sob a mesma licença.

## Licença

Copyright © 2026 La.BUILD. Software livre sob a [GNU GPL v3.0 apenas](LICENSE) (`GPL-3.0-only`), sem qualquer garantia. Inclui o ffmpeg.wasm, com licença própria: veja [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Projeto independente, sem vínculo com os sites citados.
