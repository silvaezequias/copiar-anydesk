# Copiar AnyDesk

Extensão para Chrome e Brave que adiciona **Copiar AnyDesk** ao menu de mensagens do WhatsApp Web.
Clique com o botão direito numa mensagem ou foto e o ID do AnyDesk vai direto para a área de transferência, pronto para colar.

- **Texto:** reconhece IDs de 9 ou 10 dígitos (`1 234 567 890` ou `1234567890`) e alias `nome@ad`. Ignora telefones como `(11) 98765-4321` e `+55 ...`.
- **Imagens:** lê prints e fotos da tela do AnyDesk com OCR. Enquanto lê, mostra uma animação de scanner sobre a imagem e no fim destaca o número encontrado.
- **Privado:** o OCR roda no seu computador ([Tesseract.js](https://github.com/naptha/tesseract.js)). Nenhuma imagem ou mensagem é enviada para fora.
- Funciona no WhatsApp Web aberto numa aba e também instalado como app (PWA).

## Instalação
1. Baixe o projeto: botão **Code → Download ZIP** e extraia.
2. Abra `chrome://extensions` (ou `brave://extensions`).
3. Ative o **Modo do desenvolvedor**.
4. Clique em **Carregar sem compactação** e escolha a pasta `copiar-anydesk`.
5. Recarregue o WhatsApp Web (F5).

Depois de atualizar os arquivos, clique em recarregar na extensão e aperte F5 no WhatsApp.

## Como usar
Clique com o botão direito na mensagem (ou na setinha dela) e escolha **Copiar AnyDesk**, logo abaixo de "Copiar".

- Se a mensagem tiver vários números, selecione o ID antes.
- Se a foto aparecer borrada no chat (ainda não baixada), abra a foto e use o menu nela.
- Confira o número no aviso preto: em fotos tiradas da tela com o celular o OCR pode trocar algum dígito.

## Estrutura
| Arquivo | Função |
|---|---|
| `manifest.json` | Configuração da extensão (Manifest V3) |
| `content.js` | Roda no WhatsApp Web: adiciona o item ao menu, pega o texto ou a imagem e mostra a animação |
| `anydesk.js` | Encontra o ID do AnyDesk num texto |
| `background.js` | Coordena: recebe o pedido, chama o OCR e copia |
| `offscreen.html` / `offscreen.js` | Documento escondido que roda o OCR e escreve na área de transferência |
| `lib/` | Tesseract.js, núcleo WebAssembly e dados do idioma inglês |

## Aviso
Projeto independente, sem relação com o AnyDesk ou o WhatsApp. Os nomes são marcas dos seus donos.
O WhatsApp Web muda a página de vez em quando, e isso pode quebrar o item do menu até a extensão ser ajustada.

## Licença
Código da extensão: [MIT](LICENSE).
Arquivos de terceiros em `copiar-anydesk/lib/`: Tesseract.js e tesseract.js-core (Apache-2.0), dados de idioma (MIT). As licenças estão junto dos arquivos.
