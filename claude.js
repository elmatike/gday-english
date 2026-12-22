// "Preguntale a Claude": botón y charla en todas las pantallas, y la conexión en Ajustes.
// La clave de quien conecta su propio Claude se guarda solo en este navegador (KEY): no va al respaldo ni a Google Drive.
import './claude-core.js';
import { esc, toast, addCustom, render } from './app.js';
import { cloud } from './cloud.js';
import { videoContext } from './watch.js';

const KEY = 'gday-claude-key', core = globalThis.GdayClaude;
const $ = s => document.querySelector(s);
const getKey = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
const owner = { is: false, ready: false, token: '' };
const conn = () => owner.is && owner.ready ? { mode: 'owner' } : getKey() ? { mode: 'key', key: getKey() } : null;

/* ---------- conexión ---------- */
let sdkP = null;
const loadSdk = () => globalThis.Anthropic ? Promise.resolve() : (sdkP ??= new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = 'vendor/anthropic.min.js'; s.onload = res; s.onerror = () => { sdkP = null; s.remove(); rej(new Error('No se pudo cargar. Revisá tu conexión.')); };
  document.head.append(s);
}));

// La extensión usa la misma conexión: se la pasa la página cada vez que se abre (ver bridge.js).
let extReady = false;
function tellExt() {
  if (!extReady || !checked) return;
  const c = conn();
  window.postMessage({ __gdayExt: 'claude', conn: !c ? null : c.mode === 'owner' ? { mode: 'owner', token: owner.token } : c }, location.origin);
}
window.addEventListener('message', e => {
  if (e.source === window && e.origin === location.origin && e.data?.__gdayExt === 'ready') { extReady = true; tellExt(); }
});

let lastSigned = null, checked = false;
export async function claudeSync() {  // se llama cuando cambia la sesión de Google
  if (cloud.configured === null || lastSigned === cloud.signedIn) return;
  lastSigned = cloud.signedIn;
  let d = { owner: false };
  if (cloud.signedIn) {
    try { const r = await fetch('/api/auth?a=claude', { cache: 'no-store', credentials: 'same-origin' }); d = await r.json(); if (!r.ok) throw 0; }
    catch { lastSigned = null; return; }  // sin conexión: se vuelve a probar en el próximo aviso
  }
  Object.assign(owner, { is: !!d.owner, ready: !!d.ready, token: d.token || '' });
  checked = true; tellExt(); draw();
  if (location.hash.startsWith('#settings')) render();
}

let keyBusy = false, keyErr = '';
export function claudeSettings() {
  const k = getKey(), head = '<h3>Claude</h3><div class="card left">';
  if (owner.is) return head + (owner.ready
    ? '<p>✓ <b>Conectado con tu Claude.</b> Solo funciona con tu cuenta de Google: nadie más puede usarlo.</p><p class="muted">Tocá el botón “Claude” en cualquier pantalla, o “Preguntar” en la extensión.</p></div>'
    : `<p class="tip">${esc(core.ERRORS.nokey)} En Vercel, agregá ANTHROPIC_API_KEY y volvé a publicar.</p></div>`);
  if (k) return head + `<p>✓ <b>Conectado con tu clave</b> (termina en ${esc(k.slice(-4))}).</p>
    <p class="muted">Está guardada solo en este navegador${extReady ? ' y en la extensión de G\'day' : ''}. Lo que preguntes se cobra en tu cuenta de la API de Claude.</p>
    <button class="btn ghost" data-a="claudeoff">Quitar mi clave</button></div>`;
  return head + `<p><b>Conectá tu Claude</b> para preguntarle lo que no entiendas, en cualquier pantalla y mientras mirás series con la extensión.</p>
    <p class="muted">Necesitás una clave de la API: se crea en <a class="link" href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a> y se paga por uso, aparte de la suscripción de claude.ai. Ponele un tope de gasto. La clave queda solo en este navegador (y en la extensión de G'day, si la tenés): nunca pasa por nuestro servidor.</p>
    <form data-form="claudekey" class="searchbar"><input id="claudekey" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-…" aria-label="Clave de la API de Claude"><button class="btn primary" ${keyBusy ? 'disabled' : ''}>${keyBusy ? 'Probando…' : 'Conectar'}</button></form>
    ${keyErr ? `<p class="tip">${esc(keyErr)}</p>` : ''}</div>`;
}
document.addEventListener('submit', async e => {
  if (e.target.dataset.form !== 'claudekey') return;
  e.preventDefault();
  const key = $('#claudekey').value.trim();
  if (!key || keyBusy) return;
  keyErr = ''; keyBusy = true; render();
  try { await loadSdk(); await core.checkKey(key); localStorage.setItem(KEY, key); toast('Claude conectado'); checked = true; tellExt(); }
  catch (err) { keyErr = err.message; }
  keyBusy = false; render(); draw();
});

/* ---------- charla ---------- */
let turns = [], isOpen = false, busy = false, err = '', draft = '';
// Pantallas de las que no se manda nada: tienen datos tuyos o mensajes de otras personas.
const PRIVATE = ['settings', 'rank', 'lobby', 'closet', 'stats'];
function context() {
  const r = (location.hash.slice(1) || 'home').split('/')[0].split('?')[0];
  if (PRIVATE.includes(r)) return '';
  if (r === 'watch') { const v = videoContext(); if (v) return v; }
  const el = r === 'grammar' ? $('.gnow') : $('#app');
  const tab = $('#nav a.on')?.textContent || '';
  return el ? `Pantalla de la app: ${tab}\n${el.innerText.replace(/\n{2,}/g, '\n').slice(0, 3000)}` : '';
}

async function send(q) {
  q = q.trim();
  if (!q || busy) return;
  const t = { q, context: context() };
  turns.push(t); busy = true; err = ''; draft = ''; draw();
  try {
    const c = conn();
    if (c?.mode === 'key') await loadSdk();
    const r = await core.ask(c, turns);
    t.a = r.answer; t.cards = r.cards;
  } catch (e) { if (turns.includes(t)) { err = e.message; draft = q; turns = turns.filter(x => x !== t); } }
  busy = false; draw();
}

const btn = document.createElement('button'), box = document.createElement('section');
btn.id = 'askbtn'; btn.type = 'button'; btn.textContent = 'Claude'; btn.title = 'Preguntale a Claude'; btn.setAttribute('aria-label', 'Preguntale a Claude');
box.id = 'askbox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Preguntale a Claude'); box.hidden = true;
document.body.append(btn, box);

function draw() {
  btn.hidden = isOpen; box.hidden = !isOpen;
  if (!isOpen) return;
  const old = $('#askq'), focused = document.activeElement === old;
  if (old && !busy && !err) draft = old.value;
  box.innerHTML = `<header><b>Preguntale a Claude</b>${turns.length ? '<button class="link" data-ask="new">Nueva</button>' : ''}<button class="askx" data-ask="close" aria-label="Cerrar">×</button></header>
    <div class="askmsgs" aria-live="polite">${!conn() ? `<p class="muted">${esc(owner.is ? core.ERRORS.nokey : 'Para preguntar, primero conectá tu Claude.')}</p><button class="btn primary" data-ask="settings">Ir a Ajustes</button>`
      : !turns.length && !err ? '<p class="muted">Preguntá lo que no entiendas: Claude lee el texto de esta pantalla.</p>' : ''}
      ${turns.map((t, i) => `<div class="askme">${esc(t.q)}</div>${t.a ? `<div class="askai">${core.html(t.a)}${t.cards.map((c, k) => `<button class="askcard" data-ask="card" data-i="${i}" data-k="${k}" ${c.saved ? 'disabled' : ''}><span><b>${esc(c.en)}</b> ${esc(c.es)}</span><em>${c.saved ? '✓ Guardada' : '+ Tarjeta'}</em></button>`).join('')}</div>` : ''}`).join('')}
      ${busy ? '<p class="muted">Pensando…</p>' : ''}${err ? `<p class="tip">${esc(err)}</p>` : ''}</div>
    ${conn() ? `<form id="askform"><textarea id="askq" rows="1" maxlength="2000" placeholder="Escribí tu pregunta" aria-label="Tu pregunta">${esc(draft)}</textarea><button class="btn primary" ${busy ? 'disabled' : ''}>Enviar</button></form>` : ''}`;
  const m = box.querySelector('.askmsgs'), last = m.querySelector('.askme:last-of-type') || [...m.querySelectorAll('.askme')].at(-1);
  m.scrollTop = last ? last.offsetTop - m.offsetTop - 8 : 0;
  if (focused || draw.focus) { const q = $('#askq'); q?.focus(); q?.setSelectionRange(q.value.length, q.value.length); draw.focus = false; }
}
btn.addEventListener('click', () => { isOpen = true; draw.focus = true; if (location.hash.startsWith('#watch')) videoContext.pause?.(); draw(); });
const close = () => { isOpen = false; draw(); btn.focus(); };
box.addEventListener('click', e => {
  const el = e.target.closest('[data-ask]'); if (!el) return;
  const a = el.dataset.ask;
  if (a === 'close') close();
  if (a === 'new') { turns = []; err = ''; draft = ''; draw.focus = true; draw(); }
  if (a === 'settings') { isOpen = false; draw(); location.hash = 'settings'; }
  if (a === 'card') {
    const c = turns[+el.dataset.i].cards[+el.dataset.k];
    toast(addCustom(c.en, c.es, 'claude', c.ex, c.exEs) ? 'Tarjeta agregada' : 'Esa tarjeta ya la tenías');
    c.saved = true; draw.focus = true; draw();
  }
});
box.addEventListener('submit', e => { e.preventDefault(); send($('#askq').value); });
box.addEventListener('keydown', e => {
  e.stopPropagation();  // que los atajos de las tarjetas y del reproductor no se activen al escribir
  if (e.key === 'Escape') close();
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.id === 'askq') { e.preventDefault(); send(e.target.value); }
});

export const claudeActions = {
  claudeoff() { try { localStorage.removeItem(KEY); } catch {} checked = true; tellExt(); toast('Clave quitada'); render(); draw(); },
};
