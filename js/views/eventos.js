// Vista Eventos — bitácora de todo lo que pasa en la finca; cada línea se corrige
import { fmtFecha, fmtMoney, esc, hoyISO, addDias } from '../util.js';
import { tablaHTML, badge, redibujarSoloTabla, chipsHTML, alTocarChip } from '../ui.js';
import { formEditarEvento } from '../forms.js';

let filtro = { q: '', tipo: '', todo: false };

// Grupos de la bitácora para los chips de arriba.
const GRUPOS = [
  { valor: '', texto: 'Todo' },
  { valor: 'partos', texto: 'Partos', tipos: ['PARTO', 'NACIMIENTO', 'PREPARTO'] },
  { valor: 'prenez', texto: 'Preñez y palpación', tipos: ['PREÑEZ', 'RESULTADO_VACÍA', 'RESULTADO_PREÑADA', 'PÉRDIDA'] },
  { valor: 'servicios', texto: 'Servicios', tipos: ['MONTA', 'INSEMINACIÓN', 'TRANSFERENCIA'] },
  { valor: 'pesajes', texto: 'Pesajes', tipos: ['PESAJE'] },
  { valor: 'sanidad', texto: 'Sanidad', categoria: 'SANIDAD' },
  { valor: 'entradas', texto: 'Entradas y salidas', tipos: ['ALTA_VACA', 'ALTA_TORO', 'ALTA_TERNERO', 'VENDIDO', 'VENDIDA', 'FALLECIDO', 'FALLECIDA', 'NOVILLA', 'BAJA'] },
  { valor: 'correcciones', texto: 'Correcciones', tipos: ['CORRECCIÓN'] },
];

// Lo que pasó, en palabras (la bitácora guarda códigos como RESULTADO_VACÍA).
const NOMBRE = {
  PARTO: 'Parto', NACIMIENTO: 'Nacimiento', PREPARTO: 'Preparto', PREÑEZ: 'Preñez',
  RESULTADO_VACÍA: 'Palpación: vacía', RESULTADO_PREÑADA: 'Palpación: preñada', PÉRDIDA: 'Perdió la preñez',
  MONTA: 'Monta', INSEMINACIÓN: 'Inseminación', TRANSFERENCIA: 'Transferencia', PESAJE: 'Pesaje',
  TRATAMIENTO: 'Sanidad', ALTA_VACA: 'Entró vaca', ALTA_TORO: 'Entró toro', ALTA_TERNERO: 'Entró ternero',
  VENDIDO: 'Venta', VENDIDA: 'Venta', FALLECIDO: 'Murió', FALLECIDA: 'Murió', NOVILLA: 'Pasó a vaca',
  CORRECCIÓN: 'Corrección',
};
export const queFue = tipo => NOMBRE[tipo] || String(tipo || '').replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase());

const DIAS_RECIENTES = 30;

// Día (de aquí, no el universal) en que se anotó.
const diaDe = e => (e.timestamp ? fmtFecha(e.timestamp) : fmtFecha(e.fecha));
const fechaHora = ts => {
  if (!ts) return '';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? String(ts).slice(0, 16)
    : `${fmtFecha(ts)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export function render(el, ctx) {
  let filas = [...ctx.state.eventos].sort((a, b) =>
    (b.timestamp || '').localeCompare(a.timestamp || ''));
  const g = GRUPOS.find(x => x.valor === filtro.tipo);
  if (g && g.valor) {
    filas = filas.filter(e => (g.tipos ? g.tipos.includes(e.tipo) : false) || (g.categoria && e.categoria === g.categoria));
  }
  if (filtro.q) {
    const q = filtro.q.toLowerCase();
    filas = filas.filter(e => [e.refId, e.tipo, queFue(e.tipo), e.causa, e.categoria]
      .some(x => String(x || '').toLowerCase().includes(q)));
  }
  // Primero lo de los últimos 30 días; lo viejo, si se pide.
  const desde = addDias(hoyISO(), -DIAS_RECIENTES);
  const viejas = filtro.todo || filtro.q ? 0 : filas.filter(e => (e.timestamp || e.fecha || '').slice(0, 10) < desde).length;
  if (viejas) filas = filas.filter(e => (e.timestamp || e.fecha || '').slice(0, 10) >= desde);
  filas = filas.slice(0, filtro.todo ? 600 : 200);

  const hoy = fmtFecha(hoyISO()), ayer = fmtFecha(addDias(hoyISO(), -1));
  const titulo = d => (d === hoy ? 'Hoy · ' + d : d === ayer ? 'Ayer · ' + d : d);

  el.innerHTML = `
    ${chipsHTML('e-chips', GRUPOS, filtro.tipo)}
    <div class="toolbar">
      <input class="search" id="e-q" type="search" placeholder="🔍 Buscar en la bitácora…" value="${esc(filtro.q)}">
      <span class="muted" style="font-size:13px;">${filtro.todo || filtro.q ? 'toda la historia' : `últimos ${DIAS_RECIENTES} días`} · toca una línea para corregirla</span>
    </div>
    <div class="table-wrap">${tablaHTML({
      columns: [
        { key: 'timestamp', label: 'Registrado', render: e => `<span class="muted">${esc(fechaHora(e.timestamp))}</span>` },
        { key: 'categoria', label: 'Categoría', render: e => badge(e.categoria) },
        { key: 'refId', label: 'Animal', render: e => `<b>${esc(e.refId)}</b>` },
        { key: 'tipo', label: 'Qué pasó', render: e => esc(queFue(e.tipo)) },
        { key: 'fecha', label: 'Fecha', render: e => fmtFecha(e.fecha) },
        { key: 'precio', label: 'Valor', num: true, render: e => e.precio != null ? fmtMoney(e.precio) : '' },
        { key: 'causa', label: 'Detalle' },
      ],
      rows: filas,
      rowAttr: e => `class="row-click" data-ev="${e.id}"`,
      fila: e => ({
        titulo: `<b>${esc(e.refId || '')}</b> ${esc(queFue(e.tipo))}`,
        detalle: [esc(e.causa || ''), e.fecha && fmtFecha(e.fecha) !== diaDe(e) ? 'del ' + fmtFecha(e.fecha) : '',
          e.precio != null ? fmtMoney(e.precio) : ''].filter(Boolean).join(' · '),
      }),
      grupo: e => titulo(diaDe(e)),
      emptyMsg: filtro.q || filtro.tipo ? 'Nada en la bitácora con ese filtro.' : 'La bitácora está vacía.',
    })}</div>
    ${viejas ? `<div class="ver-mas"><button type="button" class="btn btn-ghost" id="e-todo">Ver lo anterior (${viejas} más)</button></div>` : ''}
  `;

  el.querySelectorAll('[data-ev]').forEach(tr => tr.addEventListener('click', () => {
    const ev = ctx.state.eventos.find(x => x.id === Number(tr.dataset.ev));
    if (ev) formEditarEvento(ev, ctx);
  }));

  alTocarChip(el, 'e-chips', v => { filtro.tipo = v; render(el, ctx); });
  const todo = el.querySelector('#e-todo');
  if (todo) todo.onclick = () => { filtro.todo = true; render(el, ctx); };
  el.querySelector('#e-q').oninput = e => { filtro.q = e.target.value; redibujarSoloTabla(el, t => render(t, ctx)); };
}
