// G'day · voz: la natural se genera en el servidor (/api/tts, ver gday_tts.py); si no está disponible, la mejor voz del sistema.
// No se descarga ningún modelo. Cada frase se baja una sola vez y queda guardada en el navegador: después suena al instante
// (y sin internet). Las tarjetas que vienen se piden de antemano para que no haya espera.

export const VOICES = [  // la primera es la predeterminada
  ['aura-2-hyperion-en', 'Hyperion · australiano'], ['aura-2-theia-en', 'Theia · australiana'],
  ['aura-2-pandora-en', 'Pandora · británica'], ['aura-2-draco-en', 'Draco · británico'],
  ['aura-2-thalia-en', 'Thalia · estadounidense'], ['aura-2-arcas-en', 'Arcas · estadounidense'],
];
export const cloudVoice = { state: 'unknown' };  // unknown · ready · noconfig · limit · error

const UA = navigator.userAgent;
const IOS = /iPhone|iPad|iPod/i.test(UA) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const MOBILE = IOS || /Android/i.test(UA);
const FIRST_WAIT = 4000;  // si el servidor tarda más que esto, habla la voz del sistema (y la natural queda guardada para la próxima)
const STORE = 'voz-gday', STORE_MAX = 1500;  // el nombre no empieza con "gday-" para que sw.js no lo borre en cada versión
const synth = window.speechSynthesis;

let onChange = () => {}, pausedUntil = 0;
const cache = new Map(), inflight = new Map();
function setState(s) { if (cloudVoice.state !== s) { cloudVoice.state = s; onChange(); } }
export async function voiceInit(changed) {
  onChange = changed || onChange;
  // la voz descargable de antes (unos 90 MB) ya no se usa: se libera ese espacio
  try { caches.delete('transformers-cache'); caches.delete('kokoro-libs'); } catch {}
  try { const r = await fetch('/api/tts?a=status', { cache: 'no-store' }); setState(!r.ok ? 'error' : (await r.json()).ready ? 'ready' : 'noconfig'); }
  catch { setState('error'); }
}

/* ---------- voz natural ---------- */
const store = () => (window.caches ? caches.open(STORE).catch(() => null) : Promise.resolve(null));
async function load(url) {
  const c = await store(), hit = await c?.match(url);
  if (hit) return hit.blob();
  if (cloudVoice.state === 'noconfig' || Date.now() < pausedUntil) return null;
  let r;
  try { r = await fetch(url); } catch { return null; }
  if (!r.ok || !/^audio/.test(r.headers.get('Content-Type') || '')) {
    if (r.status === 501) setState('noconfig');
    else if (r.status === 429) { pausedUntil = Date.now() + 30000; setState('limit'); }
    else { pausedUntil = Date.now() + 15000; setState('error'); }
    return null;
  }
  setState('ready');
  const copy = r.clone(), blob = await r.blob();
  c?.put(url, copy).then(async () => {
    const ks = await c.keys();
    for (const k of ks.slice(0, Math.max(0, ks.length - STORE_MAX))) c.delete(k);
  }).catch(() => {});
  return blob;
}
function generate(text, voice) {
  const url = `/api/tts?v=${encodeURIComponent(voice)}&t=${encodeURIComponent(text)}`;
  if (cache.has(url)) return Promise.resolve(cache.get(url));
  if (inflight.has(url)) return inflight.get(url);
  const p = load(url).then(blob => {
    if (!blob) return null;
    const u = URL.createObjectURL(blob);
    cache.set(url, u);
    if (cache.size > 300) { const [k, old] = cache.entries().next().value; cache.delete(k); URL.revokeObjectURL(old); }
    return u;
  }).catch(() => null).finally(() => inflight.delete(url));
  inflight.set(url, p);
  return p;
}

// Parte el texto en frases (y las muy largas, en las comas) para que la primera parte suene antes.
function parts(text) {
  if (text.length <= 220) return [text];
  const out = [];
  let cur = '';
  // (sin "lookbehind" en las expresiones: Safari viejo no lo entiende y no cargaría el archivo)
  for (const piece of text.match(/[^.!?…;]+(?:[.!?…;]+["')\]]*|$)/g) || [text]) {
    const t = piece.trim(); if (!t) continue;
    cur = cur ? cur + ' ' + t : t;
    if (cur.length >= 80) { out.push(cur); cur = ''; }
  }
  if (cur) out.length ? (out[out.length - 1] += ' ' + cur) : out.push(cur);
  // una frase de más de 300 letras se corta en una coma
  return out.flatMap(s => {
    if (s.length <= 300) return [s];
    const r = []; let c = '';
    for (const w of s.match(/[^,]+(?:,|$)/g).map(x => x.trim()).filter(Boolean)) { if (c && (c + ' ' + w).length > 220 && c.length >= 60) { r.push(c); c = w; } else c = c ? c + ' ' + w : w; }
    if (c) r.push(c);
    return r;
  });
}

/* ---------- voz del sistema: la mejor disponible ---------- */
// Las voces "Natural", "Online", "Premium", "Enhanced" o de Google suenan mucho mejor que las básicas.
// Se evitan las voces de juguete de Apple (Bells, Bubbles, Zarvox…).
const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|ralph|kathy|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley/i;
export const enVoices = () => (synth ? synth.getVoices().filter(v => /^en/i.test(v.lang)) : []);
const quality = v => (/natural|neural|online/i.test(v.name) ? 6 : 0) + (/premium/i.test(v.name) ? 5 : 0) + (/enhanced|mejorada/i.test(v.name) ? 4 : 0)
  + (/google/i.test(v.name) ? 3 : 0) + (/en[-_](AU|GB)/i.test(v.lang) ? 1 : /en[-_]US/i.test(v.lang) ? 0.5 : 0) - (NOVELTY.test(v.name) ? 20 : 0);
export function pickVoice(chosen) {
  const vs = enVoices();
  return vs.find(v => v.voiceURI === chosen) || [...vs].sort((a, b) => quality(b) - quality(a))[0];
}
export const goodSystemVoice = () => { const v = pickVoice(); return v && quality(v) >= 3; };

/* ---------- desbloqueo del audio en el celular ---------- */
// iPhone (y a veces Android) solo deja sonar audio que arranca con un toque. La voz natural tarda en generarse,
// así que cuando está lista el toque ya "pasó" y el navegador la bloquea. Solución: un único reproductor que se
// "despierta" con el primer toque (un sonido mudo); después ese mismo reproductor puede sonar sin toque.
let player = null, unlocked = false, endPlay = null;
function getPlayer() {
  if (!player) { player = new Audio(); player.setAttribute('playsinline', ''); player.preload = 'auto'; }
  return player;
}
function silence() {
  const n = 800, b = new Uint8Array(44 + n), d = new DataView(b.buffer), s = (o, t) => [...t].forEach((c, i) => b[o + i] = c.charCodeAt(0));
  s(0, 'RIFF'); d.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
  d.setUint32(24, 8000, true); d.setUint32(28, 8000, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); s(36, 'data'); d.setUint32(40, n, true);
  b.fill(128, 44);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
const UNLOCK = ['touchend', 'pointerup', 'click', 'keydown'];
function unlock() {
  if (unlocked) return;
  unlocked = true;
  UNLOCK.forEach(t => removeEventListener(t, unlock, true));
  const p = getPlayer();
  if (p.paused && !p.src) { p.src = silence(); p.play().catch(() => {}); }
  // la voz del sistema en iPhone también necesita que la primera frase sea con un toque
  if (synth && MOBILE && !synth.speaking) { try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); } catch {} }
}
UNLOCK.forEach(t => addEventListener(t, unlock, { capture: true, passive: true }));

/* ---------- hablar y callar ---------- */
export let lastTalk = 0;
let pending = false;  // se está esperando la voz natural de lo que hay que decir
export const talking = () => !!(pending || endPlay || synth?.speaking || synth?.pending);

let current = 0;
export function hush() {
  current++; pending = false;
  synth?.cancel();
  if (player) player.pause();
  endPlay?.(false); endPlay = null;
}

function systemSay(text, rate, chosen) {
  if (!synth || !text) return;
  const u = new SpeechSynthesisUtterance(text), v = pickVoice(chosen);
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB';
  u.rate = rate;
  lastTalk = Date.now(); u.onend = u.onerror = () => { lastTalk = Date.now(); };
  synth.speak(u);
}
// suena una parte; devuelve true si terminó bien, false si el navegador no la dejó sonar
function play(url, rate) {
  return new Promise(res => {
    const p = getPlayer();
    endPlay = ok => { endPlay = null; lastTalk = Date.now(); res(ok); };
    p.onended = () => endPlay?.(true);
    p.onerror = () => endPlay?.(false);
    p.src = url;
    p.defaultPlaybackRate = p.playbackRate = rate;  // más lento sin cambiar el tono: sirve el mismo audio para todas las velocidades
    lastTalk = Date.now();
    p.play().catch(() => endPlay?.(false));
  });
}

// rate: 0.5 a 1.2. voice: una de VOICES, o '' para usar solo la voz del sistema.
export async function speak(text, { rate = 1, voice = '', sysVoice = '' } = {}) {
  hush();
  const my = ++current;
  text = String(text || '').trim();
  if (!text) return;
  if (!voice || cloudVoice.state === 'noconfig') return systemSay(text, rate, sysVoice);
  pending = true;
  try {
    const speed = Math.max(0.5, Math.min(1.2, rate)), ps = parts(text), jobs = ps.map(p => generate(p, voice));
    const first = await Promise.race([jobs[0], new Promise(r => setTimeout(() => r(null), FIRST_WAIT))]);
    if (my !== current) return;
    if (!first) return systemSay(text, rate, sysVoice);
    pending = false;
    for (let i = 0; i < ps.length; i++) {
      const url = i ? await jobs[i] : first;
      if (my !== current) return;
      if (!url || !(await play(url, speed))) {
        if (my !== current) return;
        return systemSay(ps.slice(i).join(' '), rate, sysVoice);  // lo que falta, con la voz del sistema
      }
      if (my !== current) return;
    }
  } finally { if (my === current) pending = false; }
}
// pide el audio de antemano (por ejemplo, el de la tarjeta siguiente) para que suene al instante
export function prefetch(text, { voice = '' } = {}) {
  text = String(text || '').trim();
  if (voice && text && cloudVoice.state !== 'noconfig') for (const p of parts(text)) generate(p, voice);
}
