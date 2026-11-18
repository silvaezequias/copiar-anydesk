// Roda escondido: faz o OCR (Tesseract, 100% local, nada sai do computador) e copia para a área de transferência.
let workerPromise = null;

function getWorker() {
  if (!workerPromise) {
    workerPromise = Tesseract.createWorker('eng', 1, {
      workerPath: chrome.runtime.getURL('lib/worker.min.js'),
      corePath: chrome.runtime.getURL('lib/core'),
      langPath: chrome.runtime.getURL('lib/lang'),
      workerBlobURL: false,
      cacheMethod: 'none',
      errorHandler: (e) => console.error('[Copiar AnyDesk] erro no OCR:', e),
    }).catch((e) => {
      workerPromise = null;
      throw e;
    });
  }
  return workerPromise;
}

function resetWorker() {
  const p = workerPromise;
  workerPromise = null;
  // Não espera: se o worker travou, esperar por ele travaria tudo de novo.
  if (p) p.then((w) => w.terminate()).catch(() => {});
}

function withTimeout(promise, ms, what) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, rej) => (t = setTimeout(() => rej(new Error(what + ' demorou demais')), ms))),
  ]).finally(() => clearTimeout(t));
}

// Num documento offscreen (sem tela) o img.decode() nunca termina, então usa createImageBitmap.
async function loadImage(dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  return await createImageBitmap(blob);
}

// mode 'min': usa o canal de cor mais escuro de cada pixel, assim texto colorido
// (como o número vermelho do AnyDesk) vira preto sobre fundo claro.
// mode 'gray': escala de cinza comum.
// size 'orig': tamanho original (só amplia se a imagem for pequena); 'big': 1,5x maior.
function prepare(img, mode, size) {
  const w = img.width, h = img.height, max = Math.max(w, h);
  let scale = max < 1000 ? 1600 / max : 1;
  if (size === 'big') scale *= 1.5;
  scale = Math.min(scale, 3000 / max, 3);
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  if (mode === 'gray') ctx.filter = 'grayscale(1) contrast(1.4)';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  if (mode === 'min') {
    const d = ctx.getImageData(0, 0, c.width, c.height);
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const v = Math.min(p[i], p[i + 1], p[i + 2]);
      p[i] = p[i + 1] = p[i + 2] = v;
    }
    ctx.putImageData(d, 0, 0);
  }
  return c;
}

async function ocr(dataUrl) {
  const worker = await withTimeout(getWorker(), 30000, 'Carregar o leitor de imagem');
  const img = await withTimeout(loadImage(dataUrl), 10000, 'Abrir a imagem');
  let text = '';
  // Várias tentativas: o OCR é sensível a cor e tamanho; para na primeira que achar um ID.
  const passes = [['min', 'orig'], ['gray', 'orig'], ['min', 'big'], ['gray', 'big']];
  for (const [mode, size] of passes) {
    const canvas = prepare(img, mode, size);
    const { data } = await withTimeout(worker.recognize(canvas), 40000, 'Ler a imagem');
    text = data.text || '';
    const found = AnyDeskFinder.find(text, { ocr: true });
    if (found) return { found, text, box: locate(data, found, canvas) };
  }
  return { found: null, text };
}

// Onde o número está na imagem, em frações (0–1) da largura/altura, para destacar na tela.
function locate(data, found, canvas) {
  try {
    const digits = (s) => AnyDeskFinder.fixOcr(s || '').replace(/\D/g, '');
    const isId = /^\d+$/.test(found.id);
    for (const line of data.lines || []) {
      const ok = isId ? digits(line.text).includes(found.id) : (line.text || '').includes(found.id);
      if (!ok) continue;
      let words = line.words || [];
      if (isId) {
        // Só as palavras que fazem parte do número.
        words = words.filter((w) => digits(w.text) && found.id.includes(digits(w.text)));
      }
      if (!words.length) continue;
      const x0 = Math.min(...words.map((w) => w.bbox.x0)), y0 = Math.min(...words.map((w) => w.bbox.y0));
      const x1 = Math.max(...words.map((w) => w.bbox.x1)), y1 = Math.max(...words.map((w) => w.bbox.y1));
      return { x: x0 / canvas.width, y: y0 / canvas.height, w: (x1 - x0) / canvas.width, h: (y1 - y0) / canvas.height };
    }
  } catch {}
  return null;
}

function copy(text) {
  const ta = document.getElementById('clip');
  ta.value = text;
  ta.select();
  if (!document.execCommand('copy')) throw new Error('não foi possível copiar');
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== 'offscreen') return;
  (async () => {
    if (msg.type === 'ocr') {
      try {
        return await ocr(msg.image);
      } catch (e) {
        resetWorker();
        throw e;
      }
    }
    if (msg.type === 'copy') {
      copy(msg.text);
      return { ok: true };
    }
    throw new Error('mensagem desconhecida');
  })().then(sendResponse, (e) => sendResponse({ error: String(e && e.message ? e.message : e) }));
  return true;
});
