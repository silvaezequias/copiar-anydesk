(() => {
  if (window.__copiarAnyDeskLoaded) return;
  window.__copiarAnyDeskLoaded = true;

  let last = { target: null, x: 0, y: 0 };
  const remember = (e) => {
    // Lembra em qual mensagem o menu foi aberto (botão direito ou a setinha da mensagem).
    if (e.target instanceof Element && e.target.closest('[role="menu"]')) return;
    last = { target: e.target, x: e.clientX, y: e.clientY };
  };
  document.addEventListener('contextmenu', remember, true);
  document.addEventListener('pointerdown', remember, true);

  // ---------- item "Copiar AnyDesk" dentro do menu do próprio WhatsApp ----------
  const ITEM_ATTR = 'data-copiar-anydesk';
  const ICON =
    '<path fill="currentColor" d="M4 5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1h-2V5H6v10h1v2H6a2 2 0 0 1-2-2V5Zm5 4a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V9Zm2 0v10h7V9h-7Zm1.2 2h1.3v6h-1.3v-6Zm2.4 0h1.6c1.5 0 2.3 1 2.3 3s-.8 3-2.3 3h-1.6v-6Zm1.3 1.1v3.8h.3c.7 0 1-.6 1-1.9s-.3-1.9-1-1.9h-.3Z"/>';

  function closeMenu() {
    const opts = { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true };
    document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent('keydown', opts));
    document.dispatchEvent(new KeyboardEvent('keydown', opts));
  }

  function addMenuItem(menu) {
    if (menu.querySelector(`[${ITEM_ATTR}]`)) return;
    const items = menu.querySelectorAll('button[role="menuitem"]');
    // Só em menus de mensagem (têm "Responder"/"Reply"), não no menu de conversas etc.
    const isMessageMenu = [...items].some((b) => /^(Responder|Reply|Dados da mensagem|Message info)$/i.test(b.getAttribute('aria-label') || ''));
    if (!isMessageMenu) return;
    const model =
      menu.querySelector('button[role="menuitem"][aria-label="Copiar"], button[role="menuitem"][aria-label="Copy"]') ||
      items[0];
    if (!model) return;

    const btn = model.cloneNode(true);
    btn.setAttribute(ITEM_ATTR, '1');
    btn.setAttribute('aria-label', 'Copiar AnyDesk');
    const spans = btn.querySelectorAll('span');
    const label = [...spans].reverse().find((s) => !s.querySelector('svg') && s.textContent.trim());
    if (label) label.textContent = 'Copiar AnyDesk';
    const svg = btn.querySelector('svg');
    if (svg) {
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.innerHTML = '<title>copiar-anydesk</title>' + ICON;
    }
    btn.addEventListener(
      'click',
      async (e) => {
        e.preventDefault();
        e.stopPropagation();
        let res;
        try {
          res = await collect({ selectionText: String(window.getSelection() || '') });
        } catch (err) {
          res = { error: String(err && err.message ? err.message : err) };
        }
        closeMenu();
        if (!res.found && !res.image) {
          toast(res.error ? 'Erro: ' + res.error : 'Não achei um ID do AnyDesk nessa mensagem', 'error');
          return;
        }
        chrome.runtime.sendMessage({ type: 'ad-process', res }).catch((err) => toast('Erro: ' + err.message, 'error'));
      },
      true
    );
    model.insertAdjacentElement('afterend', btn);
  }

  new MutationObserver(() => {
    for (const menu of document.querySelectorAll('[role="menu"]')) addMenuItem(menu);
  }).observe(document.body, { childList: true, subtree: true });

  function findBubble(el) {
    if (!(el instanceof Element)) el = el && el.parentElement;
    if (!el) return null;
    return el.closest('[data-id]') || el.closest('[role="row"]') || null;
  }

  function pickImage(srcUrl, bubble) {
    const imgs = [];
    if (srcUrl) imgs.push(...[...document.images].filter((i) => i.src === srcUrl));
    if (last.target instanceof HTMLImageElement) imgs.push(last.target);
    for (const el of document.elementsFromPoint(last.x, last.y)) {
      if (el instanceof HTMLImageElement) imgs.push(el);
    }
    if (bubble) imgs.push(...bubble.querySelectorAll('img'));
    const ok = imgs.filter((i) => {
      const r = i.getBoundingClientRect();
      return i.src && r.width >= 80 && r.height >= 60; // ignora fotos de perfil e emojis
    });
    ok.sort((a, b) => b.naturalWidth * b.naturalHeight - a.naturalWidth * a.naturalHeight);
    return ok[0] || null;
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  async function imageToDataUrl(img) {
    if (img.src.startsWith('data:')) return img.src;
    try {
      const resp = await fetch(img.src);
      if (resp.ok) return await blobToDataUrl(await resp.blob());
    } catch {}
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/png');
  }

  async function collect(msg) {
    const F = window.AnyDeskFinder || globalThis.AnyDeskFinder;

    // 1) Texto selecionado
    if (msg.selectionText) {
      const f = F.find(msg.selectionText);
      if (f) return { found: f };
    }

    // 2) Texto da mensagem clicada
    const bubble = findBubble(last.target);
    const textEl = bubble || (last.target instanceof Element ? last.target : null);
    if (textEl) {
      const text = (textEl.innerText || '').slice(0, 3000);
      const f = F.find(text);
      if (f) return { found: f };
    }

    // 3) Imagem da mensagem (ou da foto aberta em tela cheia)
    const img = pickImage(msg.srcUrl, bubble);
    if (img) {
      startScan(img);
      return {
        image: await imageToDataUrl(img),
        lowRes: Math.max(img.naturalWidth, img.naturalHeight) < 400,
      };
    }
    return {};
  }

  // ---------- aviso na tela ----------
  let toastEl, toastTimer;
  function toast(text, kind) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      Object.assign(toastEl.style, {
        position: 'fixed',
        left: '50%',
        bottom: '32px',
        transform: 'translateX(-50%)',
        zIndex: 2147483647,
        padding: '10px 18px',
        borderRadius: '8px',
        border: '2px solid #000',
        font: '600 14px/1.4 system-ui, Segoe UI, sans-serif',
        boxShadow: '0 4px 16px rgba(0,0,0,.3)',
        pointerEvents: 'none',
        transition: 'opacity .2s',
        maxWidth: '80vw',
        textAlign: 'center',
      });
      document.documentElement.appendChild(toastEl);
    }
    toastEl.textContent = text;
    // só preto e branco: erro inverte as cores
    toastEl.style.background = kind === 'error' ? '#fff' : '#000';
    toastEl.style.color = kind === 'error' ? '#000' : '#fff';
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    if (kind !== 'info') toastTimer = setTimeout(() => (toastEl.style.opacity = '0'), 3500);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'ad-collect') {
      collect(msg).then(sendResponse, (e) => sendResponse({ error: String(e && e.message ? e.message : e) }));
      return true;
    }
    if (msg.type === 'ad-toast') toast(msg.text, msg.kind);
    if (msg.type === 'ad-scan-end') endScan(msg.ok, msg.box);
  });

  // ---------- animação de scanner sobre a imagem enquanto o OCR roda ----------
  const CSS = `
  .cad-scan{position:fixed;z-index:2147483646;pointer-events:none;overflow:hidden;
    transition:opacity .35s ease;contain:strict}
  .cad-scan.cad-out{opacity:0}
  .cad-tint{position:absolute;inset:0;background:rgba(0,0,0,.35);
    background-image:radial-gradient(rgba(255,255,255,.28) 1px,transparent 1.2px);
    background-size:14px 14px;animation:cad-fade .3s ease}
  .cad-beam{position:absolute;left:0;right:0;top:0;height:2px;background:#fff;
    box-shadow:0 0 8px 2px rgba(255,255,255,.9),0 0 24px 6px rgba(255,255,255,.45);
    animation:cad-sweep 1.5s cubic-bezier(.45,.05,.55,.95) infinite}
  .cad-beam::before{content:"";position:absolute;left:0;right:0;bottom:2px;height:70px;
    background:linear-gradient(to top,rgba(255,255,255,.38),rgba(255,255,255,0))}
  .cad-c{position:absolute;width:18px;height:18px;border:0 solid #fff;filter:drop-shadow(0 0 3px rgba(255,255,255,.8))}
  .cad-c.tl{left:8px;top:8px;border-top-width:3px;border-left-width:3px;border-top-left-radius:6px}
  .cad-c.tr{right:8px;top:8px;border-top-width:3px;border-right-width:3px;border-top-right-radius:6px}
  .cad-c.bl{left:8px;bottom:8px;border-bottom-width:3px;border-left-width:3px;border-bottom-left-radius:6px}
  .cad-c.br{right:8px;bottom:8px;border-bottom-width:3px;border-right-width:3px;border-bottom-right-radius:6px}
  .cad-label{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);padding:4px 10px;border-radius:999px;
    background:#000;color:#fff;font:600 12px/1.3 system-ui,Segoe UI,sans-serif;letter-spacing:.04em;white-space:nowrap}
  .cad-label::after{content:"";display:inline-block;width:1.2em;text-align:left;animation:cad-dots 1.2s steps(4) infinite}
  .cad-hit{position:absolute;border:2px solid #fff;border-radius:6px;background:rgba(255,255,255,.18);
    box-shadow:0 0 0 9999px rgba(0,0,0,.35),0 0 16px rgba(255,255,255,.9);animation:cad-pop .4s cubic-bezier(.2,1.4,.4,1) both}
  .cad-scan.cad-done .cad-beam,.cad-scan.cad-done .cad-tint,.cad-scan.cad-done .cad-label{opacity:0;transition:opacity .2s}
  .cad-scan.cad-fail .cad-beam{background:#000;box-shadow:0 0 0 2px #fff;animation:none;top:50%}
  @keyframes cad-sweep{0%{top:-2px;opacity:0}8%{opacity:1}92%{opacity:1}100%{top:100%;opacity:0}}
  @keyframes cad-fade{from{opacity:0}to{opacity:1}}
  @keyframes cad-pop{from{transform:scale(1.25);opacity:0}to{transform:scale(1);opacity:1}}
  @keyframes cad-dots{0%{content:""}25%{content:"."}50%{content:".."}75%{content:"..."}}
  @media (prefers-reduced-motion:reduce){.cad-beam{animation-duration:3s}.cad-hit{animation:none}}`;

  let scan = null;

  function radiusOf(img) {
    for (let el = img, i = 0; el && i < 4; el = el.parentElement, i++) {
      const r = getComputedStyle(el).borderRadius;
      if (r && r !== '0px') return r;
    }
    return '0px';
  }

  function startScan(img) {
    removeScan(true);
    if (!document.getElementById('cad-style')) {
      const st = document.createElement('style');
      st.id = 'cad-style';
      st.textContent = CSS;
      document.documentElement.appendChild(st);
    }
    const el = document.createElement('div');
    el.className = 'cad-scan';
    el.innerHTML =
      '<div class="cad-tint"></div><div class="cad-beam"></div>' +
      '<i class="cad-c tl"></i><i class="cad-c tr"></i><i class="cad-c bl"></i><i class="cad-c br"></i>' +
      '<div class="cad-label">Lendo AnyDesk</div>';
    el.style.borderRadius = radiusOf(img);
    document.documentElement.appendChild(el);

    const s = { el, img, raf: 0, started: Date.now() };
    const follow = () => {
      if (!img.isConnected) return removeScan(true);
      const r = img.getBoundingClientRect();
      Object.assign(el.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      s.raf = requestAnimationFrame(follow);
    };
    follow();
    // Segurança: nunca deixa a animação presa na tela.
    s.safety = setTimeout(() => endScan(false, null), 100000);
    scan = s;
  }

  function removeScan(now) {
    if (!scan) return;
    const s = scan;
    scan = null;
    clearTimeout(s.safety);
    if (now) {
      cancelAnimationFrame(s.raf);
      s.el.remove();
      return;
    }
    s.el.classList.add('cad-out');
    setTimeout(() => {
      cancelAnimationFrame(s.raf);
      s.el.remove();
    }, 400);
  }

  function endScan(ok, box) {
    if (!scan) return;
    const s = scan;
    // Deixa o scanner rodar pelo menos uma passada completa, para não "piscar".
    const wait = Math.max(0, 900 - (Date.now() - s.started));
    setTimeout(() => {
      if (scan !== s) return;
      if (ok && box) {
        s.el.classList.add('cad-done');
        const pad = 0.012;
        const hit = document.createElement('div');
        hit.className = 'cad-hit';
        Object.assign(hit.style, {
          left: (box.x - pad) * 100 + '%',
          top: (box.y - pad * 1.5) * 100 + '%',
          width: (box.w + pad * 2) * 100 + '%',
          height: (box.h + pad * 3) * 100 + '%',
        });
        s.el.appendChild(hit);
        setTimeout(() => scan === s && removeScan(false), 1600);
      } else if (!ok) {
        s.el.classList.add('cad-fail');
        setTimeout(() => scan === s && removeScan(false), 700);
      } else {
        removeScan(false);
      }
    }, wait);
  }
})();
