// Vista Terneros — listado con peso y crecimiento
import { fmtFecha, fmtNum, esc, edadTexto } from '../util.js';
import { tablaHTML, badge, redibujarSoloTabla, chipsHTML, alTocarChip, mesHTML, alTocarMes, enMes } from '../ui.js';
import { gdpDe } from '../logic.js';
import { abrirFichaTernero } from '../fichas.js';
import { avatarHTML } from '../fotos.js';
import { coincide } from '../buscar.js';

let filtro = { q: '', estado: 'vivos', sexo: '', mes: '' };
const esHembra = t => /^h/i.test(t.sexo || '');
const esMacho = t => /^m/i.test(t.sexo || '');

export function render(el, ctx) {
  const { state } = ctx;
  let filas = [...state.terneros].sort((a, b) => (b.fechaNac || '').localeCompare(a.fechaNac || ''));
  if (filtro.estado === 'vivos') filas = filas.filter(t => t.activo);
  else if (filtro.estado === 'vendidos') filas = filas.filter(t => t.tipoSalida === 'VENDIDO');
  else if (filtro.estado === 'fallecidos') filas = filas.filter(t => t.tipoSalida === 'FALLECIDO');
  else if (filtro.estado === 'novillas') filas = filas.filter(t => t.tipoSalida === 'NOVILLA');
  // Sexo: los conteos de los chips salen de lo que deja el filtro de estado.
  const porEstado = filas;
  if (filtro.sexo === 'H') filas = filas.filter(esHembra);
  else if (filtro.sexo === 'M') filas = filas.filter(esMacho);
  // Mes de nacimiento: los conteos del calendario salen de lo que dejan estado y sexo.
  const antesDelMes = filas;
  if (filtro.mes) filas = filas.filter(t => enMes(t.fechaNac, filtro.mes));
  if (filtro.q) filas = filas.filter(t => coincide(t, filtro.q));

  el.innerHTML = `
    ${chipsHTML('t-chips', [
      { valor: 'vivos', texto: 'Vivos', n: state.terneros.filter(t => t.activo).length },
      { valor: 'vendidos', texto: 'Vendidos' },
      { valor: 'fallecidos', texto: 'Fallecidos' },
      { valor: 'novillas', texto: 'Pasaron a vacas' },
      { valor: '', texto: 'Todos' },
    ], filtro.estado)}
    ${chipsHTML('t-sexo', [
      { valor: '', texto: 'Hembras y machos' },
      { valor: 'H', texto: 'Terneras', n: porEstado.filter(esHembra).length },
      { valor: 'M', texto: 'Machos', n: porEstado.filter(esMacho).length },
    ], filtro.sexo)}
    <div class="toolbar">
      <input class="search" id="t-q" type="search" placeholder="🔍 Nombre, madre…" value="${esc(filtro.q)}">
      ${mesHTML('t-mes', filtro.mes, 'Nacieron en')}
      <span class="muted" style="font-size:13px;">${filas.length} ${filtro.sexo === 'H' ? (filas.length === 1 ? 'ternera' : 'terneras') : (filas.length === 1 ? 'ternero' : 'terneros')}</span>
    </div>

    <div class="table-wrap">${tablaHTML({
      columns: [
        { key: 'nombre', label: 'Nombre', render: t => `<span class="nombre-con-foto">${avatarHTML(state, t, { tam: 'sm' })}<span><b>${esc(t.nombre)}</b>${t.genetica ? ` <span class="muted">· ${esc(t.genetica)}</span>` : ''}</span></span>` },
        { key: 'sexo', label: 'Sexo' },
        { key: 'edad', label: 'Edad', render: t => edadTexto(t.fechaNac) },
        { key: 'codigoMadre', label: 'Madre', render: t => t.codigoMadre ? '🐄 ' + esc(t.codigoMadre) : (t.origen === 'COMPRADO' ? '🚚 de afuera' : '') },
        { key: 'ultimoPeso', label: 'Último peso', num: true,
          render: t => t.ultimoPeso ? `<b>${fmtNum(t.ultimoPeso, 1)} kg</b>` : '' },
        { key: 'gdp', label: 'Ganancia', num: true, render: t => {
            const g = gdpDe(state, t.nombre);
            return g != null ? fmtNum(g * 1000, 0) + ' g/día' : '';
          } },
        { key: 'estado', label: 'Estado', render: t => badge(t.activo ? 'VIVO' : (t.tipoSalida || 'NO')) },
      ],
      rows: filas,
      rowAttr: t => `class="row-click" data-nombre="${esc(t.nombre)}"`,
      fila: t => ({
        avatar: avatarHTML(state, t, { tam: 'sm' }),
        titulo: `<b>${esc(t.nombre)}</b>${t.sexo ? ` <span class="muted">· ${esc(String(t.sexo).toLowerCase())}</span>` : ''}`,
        detalle: [t.codigoMadre ? 'cría de la ' + esc(t.codigoMadre) : (t.origen === 'COMPRADO' ? 'llegó de afuera' : ''),
          t.fechaNac ? edadTexto(t.fechaNac) : ''].filter(Boolean).join(' · '),
        lado: t.activo ? (t.ultimoPeso ? `<b>${fmtNum(t.ultimoPeso, 1)} kg</b>` : '') : badge(t.tipoSalida || 'NO'),
      }),
      emptyMsg: 'No hay terneros con ese filtro.',
    })}</div>
  `;

  el.querySelector('#t-q').oninput = e => { filtro.q = e.target.value; redibujarSoloTabla(el, t => render(t, ctx)); };
  alTocarChip(el, 't-chips', v => { filtro.estado = v; render(el, ctx); });
  alTocarChip(el, 't-sexo', v => { filtro.sexo = v; render(el, ctx); });
  alTocarMes(el, 't-mes', { valor: filtro.mes, titulo: filtro.sexo === 'H' ? '¿Terneras nacidas en qué mes?' : '¿Nacidos en qué mes?',
    fechas: () => antesDelMes.map(t => t.fechaNac) }, v => { filtro.mes = v; render(el, ctx); });
  el.querySelectorAll('[data-nombre]').forEach(tr =>
    tr.addEventListener('click', () => abrirFichaTernero(tr.dataset.nombre, ctx)));
}
