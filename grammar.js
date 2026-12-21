// Gramática: el curso de inglés básico de Soy Miguel Idiomas como plan de un video por día.
// El progreso se guarda en S.grammar.done = { idDelVideo: 'AAAA-MM-DD' } (el día de estudio en que lo marcaste).
import { S, save, esc, render, dayKey, toast } from './app.js';
import { GRAMMAR, PLAYLIST } from './grammar-data.js';

let open = null;  // índice del video que se está viendo arriba (null = el de hoy)

const done = () => (S.grammar ??= { done: {} }).done;
const nextIdx = () => { const d = done(), i = GRAMMAR.findIndex(([id]) => !d[id]); return i < 0 ? GRAMMAR.length : i; };
// ya marcaste un día hoy: el siguiente queda para mañana
const doneToday = () => Object.values(done()).includes(dayKey());
const thumb = id => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

const current = () => open ?? nextIdx();

export function grammarView() {
  const d = done(), n = nextIdx(), total = GRAMMAR.length, count = GRAMMAR.filter(([id]) => d[id]).length;
  const i = current(), today = doneToday();
  const head = `<header class="top"><h2>Gramática</h2><div class="pill">${count} / ${total} días</div></header>
    <p class="muted">Curso de inglés básico de Soy Miguel Idiomas. Un video por día, en orden: miralo y marcalo como hecho.</p>
    <div class="pbar gbar"><i style="width:${count / total * 100}%"></i></div>`;

  let top;
  if (i >= total) {
    top = `<div class="card"><b class="word">¡Terminaste el curso!</b><p class="muted">Viste los ${total} días. Podés volver a cualquier clase desde la lista.</p></div>`;
  } else {
    const [id, title] = GRAMMAR[i], isDone = !!d[id], isNext = i === n;
    const label = isDone ? `Día ${i + 1} · hecho` : isNext ? (today && open == null ? `Mañana: día ${i + 1}` : `Hoy te toca: día ${i + 1}`) : `Día ${i + 1}`;
    const note = isNext && today && open == null && !isDone ? '<p class="muted">Ya hiciste el día de hoy. Si querés adelantar, podés ver este igual.</p>' : '';
    top = `<div class="card gnow">
      <small>${label}</small>
      <b class="gtitle">${esc(title)}</b>
      ${note}
      <div class="gplayer"><iframe src="https://www.youtube-nocookie.com/embed/${esc(id)}?rel=0&modestbranding=1" title="${esc(title)}"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>
      <div class="row">
        <button class="btn ${isDone ? 'ghost' : 'primary'}" data-a="gdone" data-i="${i}">${isDone ? 'Desmarcar' : '✓ Marcar como hecho'}</button>
        <a class="btn ghost" href="https://www.youtube.com/watch?v=${esc(id)}&list=${PLAYLIST}" target="_blank" rel="noopener">Abrir en YouTube</a>
      </div>
      ${open != null && open !== n && n < total ? `<button class="link" data-a="gtoday">Volver al día ${n + 1}</button>` : ''}
    </div>`;
  }

  const rows = GRAMMAR.map(([id, title], k) => {
    const ok = !!d[id], cls = [ok ? 'ok' : '', k === n ? 'next' : '', k === i ? 'on' : ''].join(' ');
    return `<li class="${cls}">
      <button class="gopen" data-a="gopen" data-i="${k}"><img src="${thumb(id)}" alt="" loading="lazy"><span><i>Día ${k + 1}${k === n ? (today ? ' · mañana' : ' · hoy') : ''}</i><b>${esc(title)}</b></span></button>
      <button class="gcheck" data-a="gdone" data-i="${k}" aria-label="${ok ? 'Desmarcar' : 'Marcar como hecho'} día ${k + 1}">${ok ? '✓' : ''}</button></li>`;
  }).join('');

  return `${head}${top}<h3>Todos los días</h3><ol class="glist">${rows}</ol>`;
}

export const grammarActions = {
  gopen(dt) { open = +dt.i === nextIdx() ? null : +dt.i; render(); scrollTo({ top: 0, behavior: 'smooth' }); },
  gtoday() { open = null; render(); scrollTo({ top: 0, behavior: 'smooth' }); },
  gdone(dt) {
    const [id] = GRAMMAR[+dt.i] || [], d = done();
    if (!id) return;
    if (d[id]) delete d[id];
    else {
      d[id] = dayKey();
      if (open === +dt.i) open = null;  // vuelve arriba el próximo día
      toast(`Día ${+dt.i + 1} hecho`);
    }
    save(); render();
  },
};
