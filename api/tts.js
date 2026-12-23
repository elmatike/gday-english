// Función de Vercel: /api/tts, la voz natural (Deepgram). Corre en el servidor más cercano a quien escucha ("edge") y le pide
// el audio al Deepgram de esa zona: desde Sídney, cada frase nueva se ahorra el viaje a Estados Unidos.
// El servidor local usa gday_tts.py, que hace lo mismo: si cambiás las voces o los límites, cambialos en los dos (y en voice.js).
export const config = { runtime: 'edge', regions: ['syd1', 'iad1', 'gru1', 'lhr1'] };

const VOICES = ['aura-2-pandora-en', 'aura-2-draco-en', 'aura-2-thalia-en', 'aura-2-arcas-en', 'aura-2-theia-en', 'aura-2-hyperion-en'];
const MAX_CHARS = 400;
const GLOBAL = 'https://api.deepgram.com';
const ZONES = { syd1: 'https://api.au.deepgram.com', bom1: 'https://api.in.deepgram.com', arn1: 'https://api.eu.deepgram.com', cdg1: 'https://api.eu.deepgram.com',
  dub1: 'https://api.eu.deepgram.com', fra1: 'https://api.eu.deepgram.com', lhr1: 'https://api.eu.deepgram.com' };

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// solo la página de G'day: que otros sitios no gasten el crédito
function ownPage(req) {
  const site = req.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  try { return new URL(req.headers.get('referer')).host === (req.headers.get('x-forwarded-host') || req.headers.get('host')); } catch { return false; }
}
const ask = (base, key, voice, text) => fetch(`${base}/v1/speak?model=${voice}&encoding=mp3`, {
  method: 'POST', headers: { Authorization: 'Token ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(8000) });

export default async function handler(req) {
  const q = new URL(req.url).searchParams, key = (process.env.DEEPGRAM_API_KEY || '').trim();
  if (req.method !== 'GET') return json({ error: 'pedido' }, 405);
  if (q.get('a') === 'status') return json({ ready: !!key });
  if (!key) return json({ error: 'noconfig' }, 501);
  if (!ownPage(req)) return json({ error: 'origen no permitido' }, 403);
  const voice = q.get('v') || '', text = (q.get('t') || '').replace(/[\x00-\x1f\x7f{}]+/g, ' ').trim();
  if (!VOICES.includes(voice) || !text || text.length > MAX_CHARS) return json({ error: 'pedido' }, 400);
  const near = ZONES[process.env.VERCEL_REGION] || GLOBAL;
  let r = null;
  for (const base of new Set([near, GLOBAL])) {  // si falla el de la zona, se prueba con el general
    r = await ask(base, key, voice, text).catch(() => null);
    if (r && (r.ok || r.status === 402 || r.status === 429)) break;
  }
  if (!r) return json({ error: 'deepgram' }, 504);
  // 402: se terminó el crédito. 429: muchos pedidos a la vez. 401 y 403: clave mal copiada o sin permiso.
  if (!r.ok) return r.status === 402 || r.status === 429 ? json({ error: 'limit' }, 429) : json({ error: r.status === 401 || r.status === 403 ? 'badkey' : 'deepgram' }, 502);
  const audio = await r.arrayBuffer();
  if (!audio.byteLength) return json({ error: 'deepgram' }, 502);
  return new Response(audio, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' } });
}
