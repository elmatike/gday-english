// G'day · en claude.ai: escribe en el cuadro de mensaje lo que preparaste con los botones del video. Nunca lo envía: eso lo hacés vos.
(() => {
  if (window.top !== window || window.__gdayClaude) return;
  window.__gdayClaude = true;
  const send = msg => new Promise(res => { try { chrome.runtime.sendMessage(msg, r => res(chrome.runtime.lastError ? null : r)); } catch { res(null); } });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const composer = () => [...document.querySelectorAll('div.ProseMirror[contenteditable="true"], div[contenteditable="true"][role="textbox"], [data-testid="chat-input"][contenteditable="true"]')].find(e => e.getClientRects().length);
  function note(text) {
    const d = document.createElement('div');
    d.textContent = text;
    d.style.cssText = 'position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:2147483647;background:#7c3aed;color:#fff;padding:10px 16px;border-radius:14px;font:500 14px -apple-system,sans-serif;max-width:80vw';
    document.documentElement.append(d); setTimeout(() => d.remove(), 7000);
  }
  function paste(el, text) {
    el.focus();
    const dt = new DataTransfer(); dt.setData('text/plain', text);
    // si la página atiende el pegado, lo cancela (dispatchEvent devuelve false)
    return !el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }
  (async () => {
    if (!(await send({ type: 'claudePeek' }))?.text) return;
    // hasta 3 minutos, por si primero hay que iniciar sesión
    for (let i = 0; i < 360; i++) {
      const el = composer();
      if (el) {
        await wait(700);  // que la página termine de armar el cuadro
        const d = await send({ type: 'claudeTake' }), box = composer();
        if (!d?.text || !box) return;
        if (!paste(box, d.text)) return note('No pude escribir el mensaje. Ya está copiado: pegalo con Cmd+V o Ctrl+V.');
        await wait(500);
        box.focus(); getSelection().selectAllChildren(box); getSelection().collapseToEnd();
        document.execCommand('insertText', false, d.tail);
        return note(d.kind === 'ask' ? 'Listo: escribí tu pregunta y mandalo.' : 'Listo: mandalo y Claude te empieza a preguntar.');
      }
      await wait(500);
    }
  })();
})();
