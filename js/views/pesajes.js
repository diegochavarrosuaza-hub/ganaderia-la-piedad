// Vista Pesajes — registro individual y masivo (día de báscula)
import * as db from '../db.js';
import { fmtFecha, fmtNum, esc, hoyISO, edadMeses } from '../util.js';
import { tablaHTML, toast, confirmar, openModal, closeModal, preguntar, esFilaCelular, mesHTML, alTocarMes, enMes } from '../ui.js';
import { registrarPesaje, eliminarPesaje } from '../logic.js';
import { formEditarPesaje } from '../forms.js';
import { imprimir, construirListaBascula } from '../print.js';
import { abrirFichaTernero } from '../fichas.js';

let mes = ''; // filtro por mes del pesaje

export function render(el, ctx) {
  const { state } = ctx;
  const todos = [...state.pesajes].sort((a, b) =>
    (b.fecha || '').localeCompare(a.fecha || '') || (b.id - a.id));
  // Sin filtro, los 120 más recientes; con mes, todos los de ese mes.
  const filas = mes ? todos.filter(p => enMes(p.fecha, mes)) : todos.slice(0, 120);

  el.innerHTML = `
    <div class="fab-row">
      <button class="btn btn-ghost btn-sm" id="btn-masivo">📋 Día de báscula</button>
      <button class="btn btn-ghost btn-sm" id="btn-lista">🖨️ Lista para la báscula (PDF)</button>
      ${mesHTML('p-mes', mes, 'Pesados en')}
      ${mes ? `<span class="cuenta-mes"><b>${filas.length}</b> pesajes</span>` : ''}
    </div>

    <div class="table-wrap">${tablaHTML({
      // En el celular: agrupados por día, sin lápiz ni caneca en cada fila;
      // tocar el pesaje abre las opciones (corregir, eliminar, ver el ternero).
      fila: p => ({
        titulo: `<b>${esc(p.nombre)}</b>`,
        detalle: [p.edadMeses != null ? fmtNum(p.edadMeses, 1) + ' meses' : '', esc(p.observaciones || '')].filter(Boolean).join(' · '),
        lado: `<b>${fmtNum(p.peso, 1)} kg</b>`,
      }),
      grupo: p => fmtFecha(p.fecha),
      columns: [
        { key: 'fecha', label: 'Fecha', render: p => fmtFecha(p.fecha) },
        { key: 'nombre', label: 'Ternero', render: p => `<b>${esc(p.nombre)}</b>` },
        { key: 'peso', label: 'Peso', num: true, render: p => `<b>${fmtNum(p.peso, 1)} kg</b>` },
        { key: 'edadMeses', label: 'Edad al pesar', render: p => p.edadMeses != null ? fmtNum(p.edadMeses, 1) + ' meses' : '' },
        { key: 'observaciones', label: 'Observaciones' },
        { key: '_a', label: '', render: p => `
            <div class="act-cell">
              <button class="btn-icon" title="Corregir" data-edit="${p.id}">✏️</button>
              <button class="btn-icon" title="Eliminar" data-del="${p.id}">🗑️</button>
            </div>` },
      ],
      rows: filas,
      rowAttr: p => `class="row-click" data-nombre="${esc(p.nombre)}" data-pid="${p.id}"`,
      emptyMsg: 'No hay pesajes registrados todavía.',
    })}</div>
  `;

  el.querySelector('#btn-masivo').onclick = () => pesajeMasivo(ctx);
  alTocarMes(el, 'p-mes', { valor: mes, titulo: '¿Pesajes de qué mes?', fechas: () => todos.map(p => p.fecha) },
    v => { mes = v; render(el, ctx); });
  el.querySelector('#btn-lista').onclick = async () => {
    const vivos = state.terneros.filter(t => t.activo);
    const nH = vivos.filter(t => /^h/i.test(t.sexo || '')).length;
    const sexo = await preguntar({ titulo: '🖨️ ¿A quiénes va a pesar?', hoja: true, opciones: [
      { texto: `Todos (${vivos.length})`, valor: 'todos' },
      { texto: `Solo terneras (${nH})`, valor: 'H' },
      { texto: `Solo machos (${vivos.length - nH})`, valor: 'M' },
    ] });
    if (!sexo) return;
    const sexoBuscado = sexo === 'todos' ? '' : sexo;
    const quien = { todos: 'terneros', H: 'terneras', M: 'machos' }[sexo];
    imprimir('lista-bascula-' + (sexoBuscado ? quien + '-' : '') + hoyISO(), 'Día de báscula', construirListaBascula(state, { sexo: sexoBuscado }),
      { subtitulo: `${sexo === 'todos' ? vivos.length : sexo === 'H' ? nH : vivos.length - nH} ${quien}` });
  };
  el.querySelectorAll('[data-nombre]').forEach(tr =>
    tr.addEventListener('click', async e => {
      if (e.target.closest('button')) return;
      if (!esFilaCelular(tr)) return abrirFichaTernero(tr.dataset.nombre, ctx);
      const p = ctx.state.pesajes.find(x => x.id === Number(tr.dataset.pid));
      if (!p) return;
      const r = await preguntar({ titulo: `⚖️ ${esc(p.nombre)} · ${fmtNum(p.peso, 1)} kg`, hoja: true,
        mensaje: `Pesaje del ${fmtFecha(p.fecha)}.`, opciones: [
          { valor: 'ver', texto: `🐮 Ver a ${p.nombre}`, detalle: 'curva de crecimiento y su historia' },
          { valor: 'editar', texto: '✏️ Corregir este pesaje' },
          { valor: 'borrar', texto: '🗑️ Eliminar este pesaje', peligro: true },
        ] });
      if (r === 'ver') abrirFichaTernero(p.nombre, ctx);
      else if (r === 'editar') formEditarPesaje(p, ctx);
      else if (r === 'borrar') borrar(p, ctx);
    }));
  el.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const p = ctx.state.pesajes.find(x => x.id === Number(b.dataset.edit));
    if (p) formEditarPesaje(p, ctx);
  }));
  el.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async e => {
    e.stopPropagation();
    const p = ctx.state.pesajes.find(x => x.id === Number(b.dataset.del));
    if (p) borrar(p, ctx);
  }));
}

async function borrar(p, ctx) {
  if (!(await confirmar(`¿Eliminar el pesaje de <b>${esc(p.nombre)}</b> del ${fmtFecha(p.fecha)} (${p.peso} kg)?`, { peligro: true, okLabel: 'Eliminar' }))) return;
  // Por aquí y no por db.del: hay que volver a sacar el último peso del ternero.
  await eliminarPesaje(p);
  toast('Pesaje eliminado.', 'info');
  ctx.refresh();
}

// Un solo formulario con todos los terneros vivos: se llenan los que se pesaron
export function pesajeMasivo(ctx) {
  const vivos = ctx.state.terneros.filter(t => t.activo)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  if (!vivos.length) return toast('No hay terneros vivos para pesar.', 'error');

  const filas = vivos.map(t => `
    <div class="f-grid" style="align-items:center;">
      <div class="f-row" style="margin-bottom:6px;">
        <label style="margin:0;">${esc(t.nombre)} <span class="muted" style="font-weight:400;">
          ${t.ultimoPeso ? '(antes ' + fmtNum(t.ultimoPeso, 1) + ' kg)' : ''}</span></label>
      </div>
      <div class="f-row" style="margin-bottom:6px;">
        <input type="number" inputmode="decimal" step="0.1" placeholder="kg"
               data-peso="${esc(t.nombre)}">
      </div>
    </div>`).join('');

  const modal = openModal({
    lg: true,
    title: '📋 Pesaje masivo',
    bodyHTML: `
      <div class="f-row">
        <label>Fecha del pesaje</label>
        <input type="date" id="pm-fecha" value="${hoyISO()}">
      </div>
      <div class="hint">💡 <span>Escribe el peso solo de los terneros que pesaste hoy; los demás se dejan en blanco.</span></div>
      ${filas}
      <div class="modal-actions">
        <button class="btn btn-ghost" id="pm-cancel">Cancelar</button>
        <button class="btn btn-primary" id="pm-ok">Guardar pesajes</button>
      </div>`,
  });

  modal.querySelector('#pm-cancel').onclick = closeModal;
  modal.querySelector('#pm-ok').onclick = async () => {
    const fecha = modal.querySelector('#pm-fecha').value || hoyISO();
    const inputs = [...modal.querySelectorAll('[data-peso]')].filter(i => i.value.trim() !== '');
    if (!inputs.length) return toast('No escribiste ningún peso.', 'error');
    let ok = 0;
    for (const inp of inputs) {
      const t = ctx.state.terneros.find(x => x.nombre === inp.dataset.peso);
      try {
        await registrarPesaje({
          fecha, nombre: inp.dataset.peso, peso: parseFloat(inp.value),
          edadMeses: t ? edadMeses(t.fechaNac, fecha) : null, observaciones: '',
        });
        ok++;
      } catch { /* sigue con los demás */ }
    }
    closeModal();
    toast(`Pesaje masivo guardado: ${ok} terneros.`);
    ctx.refresh();
  };
}
