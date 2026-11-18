importScripts('anydesk.js');

const MENU_ID = 'copiar-anydesk';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: 'Copiar AnyDesk',
      contexts: ['all'],
      documentUrlPatterns: ['https://web.whatsapp.com/*'],
    });
  });
});

// ---------- documento offscreen (OCR + área de transferência) ----------
let creating = null;
async function ensureOffscreen() {
  const url = chrome.runtime.getURL('offscreen.html');
  const existing = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [url],
  });
  if (existing.length) return;
  if (!creating) {
    creating = chrome.offscreen
      .createDocument({
        url: 'offscreen.html',
        reasons: ['WORKERS', 'CLIPBOARD'],
        justification: 'Ler texto de imagens (OCR) e copiar o ID do AnyDesk.',
      })
      .finally(() => (creating = null));
  }
  await creating;
}

async function offscreen(msg) {
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', ...msg });
  if (!res || res.error) throw new Error(res ? res.error : 'sem resposta do offscreen');
  return res;
}

// ---------- comunicação com a página ----------
function toast(tabId, frameId, text, kind = 'info') {
  chrome.tabs.sendMessage(tabId, { type: 'ad-toast', text, kind }, { frameId }).catch(() => {});
}

async function collect(tabId, frameId, payload) {
  try {
    return await chrome.tabs.sendMessage(tabId, payload, { frameId });
  } catch {
    // A aba do WhatsApp já estava aberta antes de instalar a extensão: injeta o script agora.
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      files: ['anydesk.js', 'content.js'],
    });
    return await chrome.tabs.sendMessage(tabId, payload, { frameId });
  }
}

// Recebe o que foi coletado na página (ID já achado no texto, ou uma imagem para ler) e copia.
async function process(tabId, frameId, res) {
  try {
    let found = res && res.found;

    if (!found && res && res.image) {
      // Mantém o service worker acordado enquanto o OCR roda.
      const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 15000);
      let box = null;
      try {
        const r = await Promise.race([
          offscreen({ type: 'ocr', image: res.image }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('a leitura da imagem demorou demais')), 90000)),
        ]);
        found = r.found;
        box = r.box || null;
      } finally {
        clearInterval(keepAlive);
        // Encerra a animação de scanner na imagem (destacando o número, se achou).
        chrome.tabs.sendMessage(tabId, { type: 'ad-scan-end', ok: !!found, box }, { frameId }).catch(() => {});
      }
      if (!found) {
        const hint = res.lowRes ? ' (a imagem está em baixa resolução: abra a foto e tente de novo)' : '';
        toast(tabId, frameId, 'Não achei um ID do AnyDesk na imagem' + hint, 'error');
        return;
      }
    }

    if (!found) {
      toast(tabId, frameId, res && res.error ? 'Erro: ' + res.error : 'Não achei um ID do AnyDesk nessa mensagem', 'error');
      return;
    }

    await offscreen({ type: 'copy', text: found.id });
    toast(tabId, frameId, 'AnyDesk copiado: ' + found.display, 'ok');
  } catch (e) {
    console.error(e);
    toast(tabId, frameId, 'Erro ao copiar AnyDesk: ' + (e && e.message ? e.message : e), 'error');
  }
}

// Item no menu do próprio WhatsApp
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'ad-process' && sender.tab) process(sender.tab.id, sender.frameId || 0, msg.res);
});

// Item no menu do Chrome (quando ele aparece, ex.: texto selecionado)
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab) return;
  const frameId = info.frameId || 0;
  let res;
  try {
    res = await collect(tab.id, frameId, {
      type: 'ad-collect',
      selectionText: info.selectionText || '',
      srcUrl: info.mediaType === 'image' ? info.srcUrl : null,
    });
  } catch (e) {
    res = { error: e.message };
  }
  process(tab.id, frameId, res);
});
