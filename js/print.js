// print.js — informes en PDF usando el diálogo de impresión del navegador
// (en el computador: "Guardar como PDF"; en el celular: "Guardar como PDF" o imprimir)
//
// Diseño (v33): hoja carta, letra mínima de 12 px, todo legible en blanco y negro.
// Las listas de campo (báscula, palpación) dejan casillas del tamaño de la mano.
import { esc, fmtFecha, fmtNum, hoyISO, diasEntre, mesKey, mesLabel, edadTexto } from './util.js';
import { kpisHato, alertas, geneticasHato, TIPO_SERVICIO, vacasSinServicio, estadoReproductivo,
         origenDe, ORIGEN_PRENEZ, gdpDe, esToro, montasDeToro, prenecesDe, serviciosDe, criasDe,
         pesajesDe, tratamientosDe } from './logic.js';

// El nombre de la finca sale de la cabecera (que a su vez sale de Ajustes).
const nombreFinca = () => (document.querySelector('.topbar h1')?.textContent || 'Ganadería La Piedad')
  .replace(/^🐄\s*/, '').trim();

const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fechaLarga = (iso) => {
  const [a, m, d] = iso.split('-').map(Number);
  return `${d} de ${MESES_LARGOS[m - 1]} de ${a}`;
};
const mesLargo = (key) => {
  const [a, m] = key.split('-').map(Number);
  return `${MESES_LARGOS[m - 1]} ${a}`;
};
// Texto seguro dentro de content: "…" de una regla @page.
const cssTexto = (s) => String(s).replace(/[\\"]/g, '\\$&').replace(/\n/g, ' ');

// Llena #print-root, ajusta el título (nombre sugerido del PDF) y abre el diálogo.
export function imprimir(tituloArchivo, titulo, bodyHTML, { subtitulo = '' } = {}) {
  const root = document.getElementById('print-root');
  const finca = nombreFinca();
  const hoy = hoyISO();
  // El pie con el número de hoja va en el margen de cada página (Chrome lo
  // dibuja con @page; donde no, simplemente no aparece).
  root.innerHTML = `
    <style>@page {
      @bottom-left { content: "${cssTexto(finca + ' · ' + titulo + ' · ' + fmtFecha(hoy))}"; font: 9pt system-ui, sans-serif; color: #4b574d; }
      @bottom-right { content: "Hoja " counter(page) " de " counter(pages); font: 9pt system-ui, sans-serif; color: #4b574d; }
    }</style>
    <div class="print-head">
      <div>
        <div class="print-finca">${esc(finca)}</div>
        <h1>${esc(titulo)}</h1>
        ${subtitulo ? `<div class="print-sub">${esc(subtitulo)}</div>` : ''}
      </div>
      <div class="print-fecha"><b>${fechaLarga(hoy)}</b></div>
    </div>
    ${bodyHTML}`;

  const tituloOriginal = document.title;
  document.title = tituloArchivo; // el navegador lo sugiere como nombre del PDF
  const restaurar = () => {
    document.title = tituloOriginal;
    root.innerHTML = '';
    window.removeEventListener('afterprint', restaurar);
  };
  window.addEventListener('afterprint', restaurar);
  window.print();
  // por si el navegador no dispara afterprint (algunos móviles)
  setTimeout(restaurar, 60000);
}

function tablaPrint(columns, rows, { clase = '' } = {}) {
  const head = columns.map(c => `<th${c.num ? ' class="num"' : ''}${c.ancho ? ` style="width:${c.ancho}"` : ''}>${esc(c.label)}</th>`).join('');
  const body = rows.map(r => r.grupo
    ? `<tr class="pt-grupo"><td colspan="${columns.length}">${esc(r.grupo)}</td></tr>`
    : `<tr>${columns.map(c => {
      const v = c.render ? c.render(r) : esc(r[c.key] ?? '');
      return `<td${c.num ? ' class="num"' : ''}>${v === '' || v == null ? '—' : v}</td>`;
    }).join('')}</tr>`).join('');
  return `<table class="print-table ${clase}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

const faltan = (fecha) => {
  const d = diasEntre(hoyISO(), fecha);
  return d == null ? '—' : (d < 0 ? `hace ${-d} días` : (d === 0 ? 'hoy' : d + ' días'));
};
const lista = (chapetas) => chapetas.map(esc).join(' · ');
const barraPrint = (pct) => `<span class="pb"><i style="width:${Math.max(0, Math.min(100, Math.round(pct)))}%"></i></span>`;
const casilla = (texto = '') => `<span class="print-casilla">${texto}</span>`;
const linea = () => '<span class="print-linea"></span>';

// Observaciones que solo repiten el origen de la preñez: en papel no aportan.
const OBS_OBVIA = /^(transferencia de embri[oó]n( sexado)?|monta natural( \(toro\))?|inseminaci[oó]n)$/i;

// Cuánto lleva una preñez (0–100) según sus propias fechas.
function avanceGestacion(p) {
  const total = diasEntre(p.fechaPrenez, p.fechaProbParto) || 280;
  const lleva = diasEntre(p.fechaPrenez, hoyISO());
  return lleva == null ? 0 : (lleva / total) * 100;
}

// Agrupa una lista ya ordenada por una clave, devolviendo filas de grupo intercaladas.
function conGrupos(items, clave, titulo) {
  const out = [];
  let actual = null;
  for (const it of items) {
    const k = clave(it);
    if (k !== actual) {
      actual = k;
      const n = items.filter(x => clave(x) === k).length;
      out.push({ grupo: `${titulo(k)} · ${n === 1 ? '1 vaca' : n + ' vacas'}` });
    }
    out.push(it);
  }
  return out;
}

// ── Informe general de la finca ──────────────────────────────────
// Hoja 1 = qué toca (cifras, lista para chulear, calendario de partos);
// de la hoja 2 en adelante, las tablas.
export function construirInformeGeneral(state) {
  const hoy = hoyISO();
  const hato = kpisHato(state);
  const al = alertas(state);
  const activas = state.prenez.filter(p => p.estado === 'PREÑADA')
    .sort((a, b) => (a.fechaProbParto || '').localeCompare(b.fechaProbParto || ''));
  const sinPrenar = hato.vacasActivas - new Set(activas.map(p => p.chapeta)).size;
  const pct = hato.vacasActivas ? Math.round(activas.length / hato.vacasActivas * 100) : 0;

  const kpis = [
    [hato.vacasActivas, 'vacas activas'], [activas.length, `preñadas (${pct} %)`], [sinPrenar, 'sin preñar'],
    [hato.ternerosVivos, 'terneros vivos'], [hato.toros, 'toros'], [hato.totalAnimales, 'animales en total'],
  ];

  // Lo que toca, agrupado: una línea por cosa que hacer, no una por vaca.
  const tareas = [];
  const porFecha = (arr) => {
    const m = new Map();
    for (const p of arr) { if (!m.has(p.fechaProbParto)) m.set(p.fechaProbParto, []); m.get(p.fechaProbParto).push(p); }
    return [...m.entries()];
  };
  for (const [f, ps] of porFecha(al.partosVencidos)) {
    tareas.push({ tipo: 'Partos', tono: 'rojo', que: `${lista(ps.map(p => p.chapeta))}: el parto estaba previsto para el ${fmtFecha(f)}`,
      det: `Van ${-ps[0].dias} días de atraso. Si ya parió, regístrelo en la app; si no, que la revise el veterinario.` });
  }
  for (const [f, ps] of porFecha(al.partosProximos)) {
    tareas.push({ tipo: 'Partos', tono: 'rosa', que: `Vigilar a ${lista(ps.map(p => p.chapeta))}: ${ps.length === 1 ? 'pare' : 'paren'} el ${fmtFecha(f)}`,
      det: ps[0].dias === 0 ? 'Es hoy.' : `Faltan ${ps[0].dias} días.` });
  }
  if (al.preparto.length) {
    tareas.push({ tipo: 'Preparto', tono: 'ambar', que: `Pasar a preparto: ${lista(al.preparto.map(p => p.chapeta))}`,
      det: `La primera pare el ${fmtFecha(al.preparto[0].fechaProbParto)}. Anótelo en la ficha de cada una.` });
  }
  if (al.serviciosPorConfirmar.length) {
    tareas.push({ tipo: 'Palpar', tono: 'azul', que: `Palpar: ${lista(al.serviciosPorConfirmar.map(s => s.chapeta))}`,
      det: `Servicios sin confirmar; el más viejo es de hace ${al.serviciosPorConfirmar[0].dias} días.` });
  }
  for (const c of al.ciclo) {
    tareas.unshift({ tipo: 'Ciclo', tono: 'morado', que: `${esc(c.paso.que)}: ${lista(c.vacas)}`,
      det: `${c.dias === 0 ? 'Toca hoy' : c.dias === 1 ? 'Toca mañana' : `Tocaba el ${fmtFecha(c.paso.fecha)}`} · lote del ${fmtFecha(c.lote.fechaInicio)}.` });
  }
  for (const t of al.reaplicaciones) {
    tareas.push({ tipo: 'Sanidad', tono: t.dias < 0 ? 'rojo' : 'ambar', que: `Reaplicar ${esc(t.producto)} (${esc(t.aplicadoA)})`,
      det: t.dias < 0 ? `Tocaba el ${fmtFecha(t.fechaReaplicar)}: va ${-t.dias} días atrasado. Si ya se hizo, regístrelo para que deje de salir.`
        : (t.dias === 0 ? 'Toca hoy.' : `Toca el ${fmtFecha(t.fechaReaplicar)} (en ${t.dias} días).`) });
  }
  if (!al.partosVencidos.length && !al.partosProximos.length) {
    const sig = activas.find(p => p.fechaProbParto >= hoy);
    if (sig) {
      const mismos = activas.filter(p => p.fechaProbParto === sig.fechaProbParto);
      tareas.push({ tipo: 'Partos', tono: 'rosa', que: `Próximo parto: ${lista(mismos.map(p => p.chapeta))} el ${fmtFecha(sig.fechaProbParto)}`,
        det: `Faltan ${diasEntre(hoy, sig.fechaProbParto)} días.${mismos.every(p => p.fechaPreparto) ? ' Ya están en preparto.' : ''}` });
    }
  }

  // Calendario: partos por mes (los atrasados van en su propia columna).
  const atrasadas = activas.filter(p => p.fechaProbParto && p.fechaProbParto < hoy);
  const meses = new Map();
  for (const p of activas) {
    if (!p.fechaProbParto || p.fechaProbParto < hoy) continue;
    const k = mesKey(p.fechaProbParto);
    if (!meses.has(k)) meses.set(k, []);
    meses.get(k).push(p.chapeta);
  }
  const columnas = [
    ...(atrasadas.length ? [['atrasadas', atrasadas.map(p => p.chapeta)]] : []),
    ...[...meses.entries()].sort((a, b) => a[0].localeCompare(b[0])),
  ];
  const maxMes = Math.max(1, ...columnas.map(c => c[1].length));
  const calendario = columnas.length ? `
    <div class="pc-cal">${columnas.map(([k, vs]) => `
      <div class="pc-mes">
        <b>${vs.length}</b>
        <span class="pc-barra${k === 'atrasadas' ? ' tarde' : ''}" style="height:${Math.round(vs.length / maxMes * 90) + 6}px"></span>
        <span class="pc-mes-n">${k === 'atrasadas' ? 'atrasadas' : mesLabel(k)}</span>
        <span class="pc-vacas">${lista([...vs].sort())}</span>
      </div>`).join('')}
    </div>` : '<p class="print-nota">No hay preñeces activas.</p>';

  const barras = (filas) => {
    const max = Math.max(1, ...filas.map(f => f[1]));
    return filas.map(([n, v]) => `<div class="pbar-fila"><span>${esc(n)}</span>${barraPrint(v / max * 100)}<b>${v}</b></div>`).join('');
  };
  const origenes = Object.entries(activas.reduce((m, p) => {
    const o = ORIGEN_PRENEZ[origenDe(p)] || 'Por confirmar';
    m[o] = (m[o] || 0) + 1; return m;
  }, {})).sort((a, b) => b[1] - a[1]);

  const sinServicio = vacasSinServicio(state);
  const ternerosVivos = state.terneros.filter(t => t.activo)
    .sort((a, b) => (a.fechaNac || '').localeCompare(b.fechaNac || ''));
  const toros = state.vacas.filter(v => esToro(v) && v.estado === 'ACTIVA');
  const sanidad = (state.tratamientos || []).filter(t => t.estado !== 'HECHO' && t.fechaReaplicar)
    .sort((a, b) => a.fechaReaplicar.localeCompare(b.fechaReaplicar));
  const conNotas = activas.filter(p => p.observaciones && !OBS_OBVIA.test(p.observaciones.trim()));

  return `
    <div class="pk">${kpis.map(([v, l], i) => `<div${i === 1 ? ' class="destacado"' : ''}><b>${v}</b><span>${l}</span></div>`).join('')}</div>

    <h2>Qué toca esta semana <small>chulee cuando lo haga</small></h2>
    ${tareas.length ? `<div class="pt-lista">${tareas.map(t => `
      <div class="pt-tarea">
        <span class="pt-check"></span>
        <span class="pt-tipo t-${t.tono}">${t.tipo}</span>
        <div><b>${t.que}</b><span>${t.det}</span></div>
      </div>`).join('')}</div>` : '<p class="print-nota">Todo al día: no hay partos cercanos, palpaciones ni refuerzos pendientes.</p>'}

    <h2>Calendario de partos <small>${activas.length} preñadas, por mes de parto probable</small></h2>
    ${calendario}

    <div class="p-dos">
      <div><h3>Genética de las vacas activas</h3>${barras(geneticasHato(state).map(g => [g.label, g.value]))}</div>
      <div><h3>Cómo quedaron las ${activas.length} preñadas</h3>${barras(origenes)}</div>
    </div>

    <h2 class="p-nueva">Preñeces activas (${activas.length}) <small>la línea es para anotar el día que pare</small></h2>
    ${activas.length ? tablaPrint([
      { key: 'chapeta', label: 'Vaca', render: p => `<b class="p-chapeta">${esc(p.chapeta)}</b>` },
      { key: 'origen', label: 'Origen', render: p => ORIGEN_PRENEZ[origenDe(p)] || 'por confirmar' },
      { key: 'fechaPrenez', label: 'Preñez', render: p => fmtFecha(p.fechaPrenez) },
      { key: 'fechaProbParto', label: 'Parto prob.', render: p => `<b>${fmtFecha(p.fechaProbParto)}</b>` },
      { key: 'faltan', label: 'Faltan', render: p => faltan(p.fechaProbParto) },
      { key: 'gest', label: 'Gestación', ancho: '110px', render: p => barraPrint(avanceGestacion(p)) },
      { key: 'pario', label: 'Parió el', ancho: '110px', render: () => linea() },
    ], conGrupos(activas, p => mesKey(p.fechaProbParto), k => mesLargo(k))) : '<p class="print-nota">Ninguna.</p>'}
    ${conNotas.length ? `<div class="print-notas"><b>Notas</b>${conNotas.map(p => `<span><b>${esc(p.chapeta)}</b>: ${esc(p.observaciones)}</span>`).join('')}</div>` : ''}

    <h2>Terneros vivos (${ternerosVivos.length})</h2>
    ${ternerosVivos.length ? tablaPrint([
      { key: 'nombre', label: 'Nombre', render: t => `<b>${esc(t.nombre)}</b>` },
      { key: 'sexo', label: 'Sexo' },
      { key: 'edad', label: 'Edad', render: t => edadTexto(t.fechaNac) },
      { key: 'codigoMadre', label: 'Madre' },
      { key: 'ultimoPeso', label: 'Último peso', num: true, render: t => t.ultimoPeso ? fmtNum(t.ultimoPeso, 1) + ' kg' : '' },
      { key: 'fechaUltimoPesaje', label: 'Pesado el', render: t => t.fechaUltimoPesaje ? fmtFecha(t.fechaUltimoPesaje) : '' },
      { key: 'gdp', label: 'Ganancia', num: true, render: t => { const g = gdpDe(state, t.nombre); return g != null ? fmtNum(g * 1000, 0) + ' g/día' : ''; } },
    ], ternerosVivos) : '<p class="print-nota">Ninguno.</p>'}

    <h2>Vacas sin servicio (${sinServicio.length}) <small>ya pasó el descanso y no tienen monta ni inseminación</small></h2>
    ${sinServicio.length ? tablaPrint([
      { key: 'chapeta', label: 'Vaca', render: x => `<b class="p-chapeta">${esc(x.vaca.chapeta)}</b>` },
      { key: 'genetica', label: 'Genética', render: x => esc(x.vaca.genetica) },
      { key: 'ultimoParto', label: 'Último parto', render: x => fmtFecha(x.vaca.ultimoParto) },
      { key: 'diasVacia', label: 'Días sin servicio', num: true, render: x => x.diasVacia > 150 ? `<b>${x.diasVacia}</b>` : String(x.diasVacia) },
      { key: 'criaActual', label: 'Cría actual', render: x => esc(x.vaca.criaActual) },
    ], sinServicio) : '<p class="print-nota">Ninguna: todas están preñadas o en proceso.</p>'}

    ${toros.length ? `<h2>Toros (${toros.length})</h2>${tablaPrint([
      { key: 'chapeta', label: 'Nombre', render: t => `<b>${esc(t.chapeta)}</b>` },
      { key: 'genetica', label: 'Raza' },
      { key: 'edad', label: 'Edad', render: t => edadTexto(t.fechaNac) },
      { key: 'montas', label: 'Montas registradas', num: true, render: t => String(montasDeToro(state, t.chapeta).length) },
    ], toros)}` : ''}

    ${sanidad.length ? `<h2>Sanidad: refuerzos pendientes (${sanidad.length})</h2>${tablaPrint([
      { key: 'producto', label: 'Producto', render: t => `<b>${esc(t.producto)}</b>` },
      { key: 'aplicadoA', label: 'Aplicado a' },
      { key: 'fecha', label: 'Aplicado el', render: t => fmtFecha(t.fecha) },
      { key: 'fechaReaplicar', label: 'Reaplicar el', render: t => fmtFecha(t.fechaReaplicar) },
      { key: 'faltan', label: 'Faltan', render: t => faltan(t.fechaReaplicar) },
    ], sanidad)}` : ''}

    <p class="print-nota p-final">TE = transferencia de embrión · MN = monta con toro · IA = inseminación. Datos de la app al ${fmtFecha(hoy)}.</p>`;
}

// ── Lista de báscula: para llevar al corral el día del pesaje ────
// sexo: '' = todos, 'H' = solo terneras, 'M' = solo machos.
export function construirListaBascula(state, { sexo = '' } = {}) {
  const vivos = state.terneros.filter(t => t.activo && (!sexo || String(t.sexo || '').toUpperCase().startsWith(sexo)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return `
    <div class="p-campos">
      <span>Fecha ${linea()}</span><span>Pesó ${linea()}</span><span>Anotó ${linea()}</span>
    </div>
    ${tablaPrint([
      { key: 'n', label: '#', ancho: '26px', render: t => `<span class="p-num">${vivos.indexOf(t) + 1}</span>` },
      { key: 'nombre', label: 'Ternero', render: t => `<b class="p-nombre">${esc(t.nombre)}</b>` },
      { key: 'sexo', label: 'Sexo' },
      { key: 'codigoMadre', label: 'Madre' },
      { key: 'edad', label: 'Edad', render: t => edadTexto(t.fechaNac) },
      { key: 'ultimoPeso', label: 'Peso anterior', render: t => t.ultimoPeso
          ? `<b>${fmtNum(t.ultimoPeso, 1)} kg</b> ${t.fechaUltimoPesaje ? fmtFecha(t.fechaUltimoPesaje).slice(0, 5) : ''}` : 'sin peso' },
      { key: '_hoy', label: 'Peso hoy', ancho: '104px', render: () => casilla('kg') },
      { key: '_nota', label: 'Nota', render: () => linea() },
    ], vivos, { clase: 'campo' })}
    <p class="print-nota">Orden alfabético. Al terminar, páselo a la app: <b>Registrar › Pesaje › Día de báscula</b>.</p>`;
}

// ── Vacas sin preñar, para el día de palpación ──────────────────
export function construirListaPalpacion(state) {
  const hoy = hoyISO();
  const vacas = state.vacas
    .filter(v => !esToro(v) && v.estado === 'ACTIVA' && estadoReproductivo(state, v).estado !== 'PREÑADA')
    .map(v => ({ v, dias: v.ultimoParto ? diasEntre(v.ultimoParto, hoy) : null }))
    .sort((a, b) => (b.dias ?? -1) - (a.dias ?? -1));
  return `
    <div class="p-campos p-campos-2">
      <span class="print-nota">Primero las que más llevan desde el último parto. Marque <b>P</b> si quedó preñada o <b>V</b> si está vacía, y anote los meses que calcula el veterinario.</span>
      <span>Veterinario ${linea()}</span>
    </div>
    ${tablaPrint([
      { key: 'n', label: '#', ancho: '24px', render: x => `<span class="p-num">${vacas.indexOf(x) + 1}</span>` },
      { key: 'chapeta', label: 'Vaca', render: x => `<b class="p-nombre">${esc(x.v.chapeta)}</b>` },
      { key: 'codigo', label: 'Código', render: x => esc(x.v.codigo) },
      { key: 'genetica', label: 'Genética', render: x => esc(x.v.genetica) },
      { key: 'ultimoParto', label: 'Últ. parto', render: x => x.v.ultimoParto ? fmtFecha(x.v.ultimoParto) : 'sin dato' },
      { key: 'dias', label: 'Días', num: true, render: x => x.dias == null ? '' : (x.dias > 365 ? `<b>${x.dias}</b>` : String(x.dias)) },
      { key: 'pv', label: 'P / V', ancho: '76px', render: () => `${casilla('P')} ${casilla('V')}` },
      { key: '_nota', label: 'Meses · nota', render: () => linea() },
    ], vacas, { clase: 'campo pv' })}
    <p class="print-nota">Días en negrita = más de un año desde el parto. Después regístrelo en la app: <b>Registrar › Palpación</b>.</p>`;
}

// ── Lista de vacas (la que se esté viendo, con su filtro) ────────
export function construirListaVacas(state, filas, repro) {
  return tablaPrint([
    { key: 'chapeta', label: 'Chapeta', render: v => `<b class="p-chapeta">${esc(v.chapeta)}</b>` + (v.nombre ? ' · ' + esc(v.nombre) : '') },
    { key: 'codigo', label: 'Código' },
    { key: 'genetica', label: 'Genética' },
    { key: 'edad', label: 'Edad', render: v => edadTexto(v.fechaNac) },
    { key: 'ultimoParto', label: 'Último parto', render: v => fmtFecha(v.ultimoParto) },
    { key: 'criaActual', label: 'Cría actual' },
    { key: 'repro', label: 'Reproducción', render: v => {
        const r = repro.get(v.chapeta) || {};
        if (r.estado === 'PREÑADA') return '<b>preñada</b> · parto ' + fmtFecha(v.fechaProbParto);
        if (r.estado === 'EN_CICLO') return 'en ciclo' + (r.paso ? ` · ${esc(r.paso.que.toLowerCase())} el ${fmtFecha(r.paso.fecha)}` : '');
        if (r.estado === 'ESPERANDO') return `servicio hace ${r.diasServicio} d` + (r.listoParaPalpar ? ' · <b>palpar</b>' : '');
        if (r.estado === 'SIN_SERVICIO') return `${r.diasVacia} días sin servicio`;
        if (r.estado === 'DESCANSO') return `descansando (${r.diasVacia} d)`;
        if (r.estado === 'NOVILLA') return 'novilla';
        return '';
      } },
    { key: 'estado', label: 'Estado' },
  ], filas);
}

// ── Hoja de vida de una vaca, hecha para papel ───────────────────
export function construirHojaVidaVaca(state, vaca, fotoURL = '') {
  const hoy = hoyISO();
  const preneces = prenecesDe(state, vaca.chapeta);
  const activa = preneces.find(p => p.estado === 'PREÑADA');
  const servicios = serviciosDe(state, vaca.chapeta);
  const crias = criasDe(state, vaca.chapeta).sort((a, b) => (b.fechaNac || '').localeCompare(a.fechaNac || ''));
  const r = estadoReproductivo(state, vaca);

  let estado;
  if (activa) {
    const d = diasEntre(hoy, activa.fechaProbParto);
    const total = diasEntre(activa.fechaPrenez, activa.fechaProbParto) || 280;
    const lleva = Math.max(0, diasEntre(activa.fechaPrenez, hoy) || 0);
    estado = `<div class="hv-estado">
      <b>Preñada · pare el ${fmtFecha(activa.fechaProbParto)} (${d < 0 ? `atrasado ${-d} días` : d === 0 ? 'hoy' : `en ${d} días`})</b>
      <span>${esc(ORIGEN_PRENEZ[origenDe(activa)] || 'Origen por confirmar')} del ${fmtFecha(activa.fechaPrenez)}.${activa.fechaPreparto ? ` En preparto desde el ${fmtFecha(activa.fechaPreparto)}.` : ''}</span>
      <div class="hv-avance">${barraPrint(lleva / total * 100)}<span>${Math.min(lleva, total)} de ${total} días</span></div>
    </div>`;
  } else {
    const txt = {
      EN_CICLO: `En ciclo${r.paso ? `: sigue ${r.paso.que.toLowerCase()} el ${fmtFecha(r.paso.fecha)}` : ''}`,
      ESPERANDO: `Servicio hace ${r.diasServicio} días, falta confirmar${r.listoParaPalpar ? ': ya se puede palpar' : ''}`,
      SIN_SERVICIO: `${r.diasVacia} días sin servicio desde el último parto`,
      DESCANSO: `Descansando: parió hace ${r.diasVacia} días`,
      NOVILLA: 'Novilla: todavía no ha parido',
    }[r.estado] || `Estado: ${vaca.estado.toLowerCase()}`;
    estado = `<div class="hv-estado neutro"><b>${esc(txt)}</b></div>`;
  }

  const datos = [
    ['Código', vaca.codigo || '—'], ['Genética', vaca.genetica || '—'], ['Nació', fmtFecha(vaca.fechaNac)], ['Edad', edadTexto(vaca.fechaNac)],
    ['Último parto', fmtFecha(vaca.ultimoParto)], ['Cría actual', vaca.criaActual || '—'], ['Crías registradas', String(crias.length)],
    ['Estado', vaca.estado === 'ACTIVA' ? 'Activa' : vaca.estado.toLowerCase()],
  ];

  // Línea de tiempo con lo que la app sabe de ella, de lo más nuevo a lo más viejo.
  const t = [];
  if (activa && activa.fechaProbParto >= hoy) t.push({ f: activa.fechaProbParto, que: 'Parto probable', det: '', futuro: true });
  for (const p of preneces) {
    if (p.fechaPreparto) t.push({ f: p.fechaPreparto, que: 'Entró a preparto', det: '' });
    const fin = p.estado === 'PREÑADA' ? '' : ` · ${p.estado.toLowerCase()}`;
    const obs = OBS_OBVIA.test((p.observaciones || '').trim()) ? '' : p.observaciones;
    t.push({ f: p.fechaPrenez, que: `Preñez${fin}`, det: [ORIGEN_PRENEZ[origenDe(p)], obs].filter(Boolean).join(' · ') });
  }
  for (const s of servicios) {
    t.push({ f: s.fecha, que: `Servicio: ${TIPO_SERVICIO[s.tipo] || s.tipo}`,
      det: [s.raza, s.material, s.resultado && s.resultado !== 'PENDIENTE' ? 'resultado: ' + s.resultado.toLowerCase() : 'sin confirmar'].filter(Boolean).join(' · ') });
  }
  for (const c of crias) t.push({ f: c.fechaNac, que: `Parto: ${c.nombre} (${(c.sexo || '').toLowerCase() || 'sexo sin dato'})`, det: c.activo ? '' : (c.tipoSalida || '').toLowerCase() });
  for (const x of tratamientosDe(state, vaca)) t.push({ f: x.fecha, que: `Sanidad: ${x.producto}`, det: x.notas || '' });
  if (vaca.fechaNac) t.push({ f: vaca.fechaNac, que: 'Nacimiento', det: [vaca.genetica, vaca.codigo && 'código ' + vaca.codigo].filter(Boolean).join(', ') });
  t.sort((a, b) => (b.f || '').localeCompare(a.f || ''));

  return `<div class="hv">
    <div class="hv-top">
      ${fotoURL ? `<img class="print-foto" src="${fotoURL}" alt="">` : '<div class="hv-foto-vacia">Sin foto</div>'}
      <div class="hv-id">
        <span>Vaca</span>
        <b>${esc(vaca.chapeta)}</b>
        ${vaca.nombre ? `<em>${esc(vaca.nombre)}</em>` : ''}
        ${estado}
      </div>
    </div>
    <div class="hv-datos">${datos.map(([l, v]) => `<div><span>${l}</span><b>${esc(v)}</b></div>`).join('')}</div>

    <h2>Línea de tiempo</h2>
    <div class="hv-tiempo">${t.map(x => `
      <div class="hv-hito${x.futuro ? ' futuro' : ''}"><b>${fmtFecha(x.f)}</b><div><b>${esc(x.que)}</b>${x.det ? `<span>${esc(x.det)}</span>` : ''}</div></div>`).join('')
      || '<p class="print-nota">Sin registros.</p>'}</div>

    ${crias.length ? `<h2>Crías</h2>${tablaPrint([
      { key: 'nombre', label: 'Nombre', render: c => `<b>${esc(c.nombre)}</b>` },
      { key: 'sexo', label: 'Sexo' },
      { key: 'fechaNac', label: 'Nació', render: c => fmtFecha(c.fechaNac) },
      { key: 'pesos', label: 'Pesajes', render: c => {
          const ps = pesajesDe(state, c.nombre);
          return ps.length ? ps.map((p, i) => i === ps.length - 1 ? `<b>${fmtNum(p.peso, 0)} kg</b>` : fmtNum(p.peso, 0) + ' kg').join(' → ')
            + ` <span class="p-gris">(${fmtFecha(ps[ps.length - 1].fecha)})</span>` : '';
        } },
      { key: 'estado', label: 'Estado', render: c => c.activo ? 'en la finca' : esc((c.tipoSalida || 'salió').toLowerCase()) },
    ], crias)}` : ''}

    <h2>Notas</h2>
    ${linea()}${linea()}
  </div>`;
}

// ── Hoja de vida de un ternero (recibe el HTML de la ficha, versión completa) ──
export function imprimirFicha(tituloArchivo, titulo, fichaHTML) {
  // los botones de acción no tienen sentido en papel: el CSS de impresión los oculta
  imprimir(tituloArchivo, titulo, `<div class="print-ficha">${fichaHTML}</div>`);
}
