// Vista Vacas — listado con acceso a la hoja de vida
import { fmtFecha, esc, edadTexto, diasEntre, hoyISO } from '../util.js';
import { tablaHTML, badge, redibujarSoloTabla, chipsHTML, alTocarChip, chipEstado, mesHTML, alTocarMes, enMes } from '../ui.js';
import { prenezActivaDe, estadoReproductivo, semaforoDiasVacia, ajustes } from '../logic.js';
import { abrirFichaVaca } from '../fichas.js';
import { avatarHTML } from '../fotos.js';
import { imprimir, construirListaVacas } from '../print.js';
import { coincide } from '../buscar.js';
import { textoCiclo } from '../ciclo.js';

let filtro = { q: '', estado: 'ACTIVA', orden: 'chapeta', mes: '' };

export function render(el, ctx) {
  const { state } = ctx;
  // Si llegamos desde la tarjeta del tablero, aplicar ese filtro
  if (ctx.opciones && ctx.opciones.filtro) {
    filtro.estado = ctx.opciones.filtro;
    ctx.opciones = null;
  }
  let filas = [...state.vacas].sort((a, b) =>
    String(a.chapeta || '').localeCompare(String(b.chapeta || ''), 'es', { numeric: true }));
  filas = filas.filter(v => v.tipo !== 'toro'); // los toros tienen su propia pestaña

  // Estado reproductivo de cada vaca (para columna y filtros)
  const repro = new Map(filas.map(v => [v.chapeta, estadoReproductivo(state, v)]));
  // Cuántas hay en cada filtro, para mostrarlo en los chips.
  const cuenta = { ACTIVA: 0, PREÑADA: 0, EN_CICLO: 0, ESPERANDO: 0, SIN_SERVICIO: 0 };
  for (const v of filas) {
    if (v.estado !== 'ACTIVA') continue;
    cuenta.ACTIVA++;
    const e = repro.get(v.chapeta).estado;
    if (e in cuenta) cuenta[e]++;
  }

  if (filtro.estado === 'SIN_SERVICIO') {
    filas = filas.filter(v => repro.get(v.chapeta).estado === 'SIN_SERVICIO')
      .sort((a, b) => (repro.get(b.chapeta).diasVacia || 0) - (repro.get(a.chapeta).diasVacia || 0));
  } else if (filtro.estado === 'PRENADAS') {
    filas = filas.filter(v => repro.get(v.chapeta).estado === 'PREÑADA');
  } else if (filtro.estado === 'ESPERANDO' || filtro.estado === 'EN_CICLO') {
    filas = filas.filter(v => repro.get(v.chapeta).estado === filtro.estado);
  } else if (filtro.estado) {
    filas = filas.filter(v => v.estado === filtro.estado);
  }
  // Filtro de mes: las que tuvieron su último parto en ese mes.
  const antesDelMes = filas;
  if (filtro.mes) filas = filas.filter(v => enMes(v.ultimoParto, filtro.mes));
  if (filtro.q) filas = filas.filter(v => coincide(v, filtro.q));

  // Orden elegido (además del filtro): por chapeta, nombre, partos o días vacía.
  const vacio = x => (x ? 0 : 1);
  const prob = v => (prenezActivaDe(state, v.chapeta) || {}).fechaProbParto || '';
  const ordenes = {
    nombre: (a, b) => vacio(a.nombre) - vacio(b.nombre) || String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'),
    parto: (a, b) => vacio(a.ultimoParto) - vacio(b.ultimoParto) || String(b.ultimoParto || '').localeCompare(String(a.ultimoParto || '')),
    probable: (a, b) => vacio(prob(a)) - vacio(prob(b)) || prob(a).localeCompare(prob(b)),
    vacia: (a, b) => (repro.get(b.chapeta).diasVacia ?? -1) - (repro.get(a.chapeta).diasVacia ?? -1),
  };
  if (ordenes[filtro.orden]) filas = [...filas].sort(ordenes[filtro.orden]);

  const chips = [
    { valor: 'ACTIVA', texto: 'Activas', n: cuenta.ACTIVA },
    { valor: 'PRENADAS', texto: 'Preñadas', n: cuenta.PREÑADA },
    ...(cuenta.EN_CICLO ? [{ valor: 'EN_CICLO', texto: 'En ciclo', n: cuenta.EN_CICLO }] : []),
    { valor: 'ESPERANDO', texto: 'Por palpar', n: cuenta.ESPERANDO },
    { valor: 'SIN_SERVICIO', texto: 'Sin servicio', n: cuenta.SIN_SERVICIO },
    { valor: 'VENDIDA', texto: 'Vendidas' },
    { valor: 'FALLECIDA', texto: 'Fallecidas' },
    { valor: '', texto: 'Todas' },
  ];
  el.innerHTML = `
    ${chipsHTML('v-chips', chips, filtro.estado)}
    <div class="toolbar">
      <input class="search" id="v-q" type="search" placeholder="🔍 Número, nombre, código, cría…" value="${esc(filtro.q)}">
      <select class="filter-sel" id="v-orden" title="Ordenar">
        <option value="chapeta" ${filtro.orden === 'chapeta' ? 'selected' : ''}>↕️ Por chapeta</option>
        <option value="nombre" ${filtro.orden === 'nombre' ? 'selected' : ''}>↕️ Por nombre</option>
        <option value="parto" ${filtro.orden === 'parto' ? 'selected' : ''}>↕️ Último parto (reciente)</option>
        <option value="probable" ${filtro.orden === 'probable' ? 'selected' : ''}>↕️ Próximas a parir</option>
        <option value="vacia" ${filtro.orden === 'vacia' ? 'selected' : ''}>↕️ Más días sin servicio</option>
      </select>
      ${mesHTML('v-mes', filtro.mes, 'Parieron en')}
      <span class="muted" style="font-size:13px;">${filas.length} vacas</span>
      <button class="btn btn-ghost btn-sm" id="btn-lista-vacas" title="Imprimir esta lista">🖨️ PDF</button>
      ${filtro.estado === 'SIN_SERVICIO' ? `<span class="muted" style="font-size:12.5px;">
        (parieron hace más de ${ajustes(state).esperaPosparto} días y no tienen monta ni inseminación registrada)</span>` : ''}
    </div>

    <div class="table-wrap">${tablaHTML({
      columns: [
        { key: 'chapeta', label: 'Chapeta', render: v =>
            `<span class="nombre-con-foto">${avatarHTML(state, v, { tam: 'sm' })}<span><b>${esc(v.chapeta)}</b>${v.nombre ? ` <span class="nombre-vaca">${esc(v.nombre)}</span>` : ''}</span></span>` },
        { key: 'codigo', label: 'Código' },
        { key: 'genetica', label: 'Genética' },
        { key: 'edad', label: 'Edad', render: v => edadTexto(v.fechaNac) },
        { key: 'ultimoParto', label: 'Último parto', render: v => fmtFecha(v.ultimoParto) },
        { key: 'criaActual', label: 'Cría actual' },
        { key: 'prenez', label: 'Reproducción', render: v => {
            const r = repro.get(v.chapeta) || {};
            const p = prenezActivaDe(state, v.chapeta);
            if (r.estado === 'PREÑADA' && p) return `🤰 parto ${fmtFecha(p.fechaProbParto)}`;
            if (r.estado === 'EN_CICLO') return `🗓️ en ciclo · ${esc(textoCiclo(r))}`;
            if (r.estado === 'ESPERANDO') {
              return `⏳ ${r.listoParaPalpar ? '<span class="badge badge-vigente">listo para palpar</span>' : 'servicio hace ' + r.diasServicio + ' d'}`;
            }
            if (r.estado === 'SIN_SERVICIO') {
              const sem = semaforoDiasVacia(r.diasVacia);
              return `<span class="badge badge-sinservicio-${sem}">⏰ ${r.diasVacia} días sin servicio</span>`;
            }
            if (r.estado === 'DESCANSO') return `<span class="muted">descansando (${r.diasVacia} d)</span>`;
            if (r.estado === 'NOVILLA') return '<span class="muted">novilla</span>';
            return '';
          } },
        { key: 'estado', label: 'Estado', render: v => badge(v.estado) },
      ],
      rows: filas,
      rowAttr: v => `class="row-click" data-chapeta="${esc(v.chapeta)}"`,
      fila: v => {
        const [detalle, chip] = resumen(state, v, repro.get(v.chapeta) || {});
        return {
          avatar: avatarHTML(state, v, { tam: 'sm' }),
          titulo: `<b>${esc(v.chapeta)}</b>${v.nombre ? ` <span class="nombre-vaca">${esc(v.nombre)}</span>` : ''}`,
          detalle, lado: chip,
        };
      },
      emptyMsg: 'No hay vacas con ese filtro.',
    })}</div>
  `;

  alTocarChip(el, 'v-chips', v => { filtro.estado = v; render(el, ctx); });
  alTocarMes(el, 'v-mes', { valor: filtro.mes, titulo: '¿Las que parieron en qué mes?',
    fechas: () => antesDelMes.map(v => v.ultimoParto) }, v => { filtro.mes = v; render(el, ctx); });
  el.querySelector('#btn-lista-vacas').onclick = () => {
    const nombreFiltro = (chips.find(c => c.valor === filtro.estado) || {}).texto || '';
    imprimir('vacas-' + (filtro.estado || 'todas').toLowerCase(), 'Lista de vacas', construirListaVacas(state, filas, repro),
      { subtitulo: `${filas.length} vacas · ${nombreFiltro}${filtro.q ? ' · búsqueda: ' + filtro.q : ''}` });
  };
  el.querySelector('#v-q').oninput = e => { filtro.q = e.target.value; redibujarSoloTabla(el, t => render(t, ctx)); };
  el.querySelector('#v-orden').onchange = e => { filtro.orden = e.target.value; render(el, ctx); };
  el.querySelectorAll('[data-chapeta]').forEach(tr =>
    tr.addEventListener('click', () => abrirFichaVaca(tr.dataset.chapeta, ctx)));
}

// Una línea de detalle y una etiqueta de estado para la lista del celular.
function resumen(state, v, r) {
  if (v.estado !== 'ACTIVA') return [v.fechaSalida ? 'salió el ' + fmtFecha(v.fechaSalida) : '', chipEstado(v.estado.charAt(0) + v.estado.slice(1).toLowerCase(), 'gris')];
  const p = prenezActivaDe(state, v.chapeta);
  if (r.estado === 'PREÑADA' && p) {
    const d = diasEntre(hoyISO(), p.fechaProbParto);
    const det = `parto ${fmtFecha(p.fechaProbParto)}${p.fechaPreparto ? ' · en preparto' : ''}`;
    if (d != null && d < 0) return [det, chipEstado('Atrasada', 'atrasada')];
    return [det, chipEstado(d != null && d <= 30 ? `Pare en ${d} d` : 'Preñada', 'prenada')];
  }
  const cria = v.criaActual ? 'cría: ' + esc(v.criaActual) : '';
  if (r.estado === 'EN_CICLO') return [esc(textoCiclo(r)), chipEstado('En ciclo', 'ciclo')];
  if (r.estado === 'ESPERANDO') {
    return [r.listoParaPalpar ? 'servicio hace ' + r.diasServicio + ' días' : `servicio hace ${r.diasServicio} días · aún no se palpa`,
      chipEstado(r.listoParaPalpar ? 'Palpar' : 'Esperando', 'palpar')];
  }
  if (r.estado === 'SIN_SERVICIO') return [`${r.diasVacia} días sin servicio${cria ? ' · ' + cria : ''}`, chipEstado('Sin servicio', 'sin')];
  if (r.estado === 'DESCANSO') return [cria || `parió hace ${r.diasVacia} días`, chipEstado('Descanso', 'descanso')];
  if (r.estado === 'NOVILLA') return [edadTexto(v.fechaNac), chipEstado('Novilla', 'ok')];
  return [cria || (v.codigo ? 'código ' + esc(v.codigo) : ''), ''];
}
