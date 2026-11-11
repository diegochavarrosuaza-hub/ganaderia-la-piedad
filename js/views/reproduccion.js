// Vista Reproducción — preñeces activas, servicios por palpar e historial
import { fmtFecha, esc, diasEntre, hoyISO } from '../util.js';
import { tablaHTML, badge, toast, confirmar, preguntar, chipEstado, esFilaCelular, redibujarSoloTabla,
         mesHTML, alTocarMes, enMes, celebrar } from '../ui.js';
import { kpisReproduccion, confirmarServicio, TIPO_SERVICIO, DIAS_GESTACION,
         origenDe, ORIGEN_PRENEZ, ajustes, prenezActivaDe, reatribuirPrenez, perderPrenez, lotesActivos } from '../logic.js';
import { ponerseAlDia, formParto, formEditarPrenez, formEditarServicio } from '../forms.js';
import { abrirFichaVaca } from '../fichas.js';
import { coincide } from '../buscar.js';
import { imprimir, construirListaPalpacion } from '../print.js';
import { formSincronizar, lotesHTML, conectarLotes } from '../ciclo.js';

// seg: qué parte se ve — 'prenadas', 'ciclo' (vacas sincronizadas), 'palpar'
// (servicios pendientes) o 'historial'. mes: el filtro de mes de cada parte.
let filtro = { q: '', seg: 'prenadas', mes: { prenadas: '', palpar: '', historial: '' } };
const VERBO_MES = { prenadas: 'Paren en', palpar: 'Servicio de', historial: 'Servicio de' };

export function render(el, ctx) {
  const { state } = ctx;
  if (ctx.opciones && ctx.opciones.seg) { filtro.seg = ctx.opciones.seg; ctx.opciones = null; }
  const k = kpisReproduccion(state);
  const aj = ajustes(state);
  const vaca = c => state.vacas.find(v => v.chapeta === c);
  const nombre = c => { const v = vaca(c); return v && v.nombre ? ` <span class="nombre-vaca">${esc(v.nombre)}</span>` : ''; };

  // El buscador filtra por la vaca (número o nombre).
  const pasa = chapeta => !filtro.q || coincide(vaca(chapeta) || { chapeta }, filtro.q);
  const activasTodas = state.prenez.filter(p => p.estado === 'PREÑADA' && pasa(p.chapeta))
    .sort((a, b) => (a.fechaProbParto || '').localeCompare(b.fechaProbParto || ''));
  const todos = state.servicios.filter(s => pasa(s.chapeta));
  const pendTodos = todos.filter(s => s.resultado === 'PENDIENTE')
    .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '')); // los más viejos primero: ya toca palparlos
  const histTodos = todos.filter(s => s.resultado !== 'PENDIENTE')
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  // Filtro de mes: preñadas por mes de parto; servicios por el mes en que se hicieron.
  const activas = activasTodas.filter(p => enMes(p.fechaProbParto, filtro.mes.prenadas));
  const pendientes = pendTodos.filter(s => enMes(s.fecha, filtro.mes.palpar));
  const historial = histTodos.filter(s => enMes(s.fecha, filtro.mes.historial));
  const enCiclo = lotesActivos(state).reduce((n, x) => n + x.vacas.length, 0);
  const nPend = state.servicios.filter(s => s.resultado === 'PENDIENTE').length;

  // Éxito por método: solo los que ya tienen palpaciones confirmadas.
  const tasas = [['monta', k.tasaMN], ['inseminación', k.tasaIA], ['transferencia', k.tasaTE]]
    .filter(([, t]) => t).map(([n, t]) => `${n} <b>${t.pct}%</b> <span class="muted">(${t.n})</span>`);

  const segs = [['prenadas', `Preñadas ${k.prenadas}`], ['ciclo', `En ciclo ${enCiclo}`], ['palpar', `Por palpar ${nPend}`], ['historial', 'Historial']];
  const listoPalpar = s => { const d = diasEntre(s.fecha, hoyISO()); return d != null && d >= aj.diasPalpar; };

  const tablaPrenadas = () => tablaHTML({
    columns: [
      { key: 'chapeta', label: 'Vaca', render: p => `<b>${esc(p.chapeta)}</b>${nombre(p.chapeta)}` },
      { key: 'fechaPrenez', label: 'Preñez', render: p => fmtFecha(p.fechaPrenez) },
      { key: 'fechaProbParto', label: 'Parto probable', render: p => `<b>${fmtFecha(p.fechaProbParto)}</b>` },
      { key: 'dias', label: 'Faltan', render: p => {
          const d = diasEntre(hoyISO(), p.fechaProbParto);
          if (d == null) return '';
          if (d < 0) return `<span class="badge badge-vencido">hace ${-d} días</span>`;
          if (d <= 30) return `<span class="badge badge-prenada">${d} días</span>`;
          return d + ' días';
        } },
      { key: 'origen', label: 'Origen', render: p => {
          const o = origenDe(p);
          return o ? badge(ORIGEN_PRENEZ[o]) : '<span class="muted">por confirmar</span>';
        } },
      { key: 'fechaPreparto', label: 'Preparto', render: p => {
          if (p.fechaPreparto) return '🌾 ' + fmtFecha(p.fechaPreparto);
          const d = diasEntre(hoyISO(), p.fechaProbParto);
          return (d != null && d >= 0 && d <= aj.diasPreparto)
            ? '<span class="badge badge-vencido">falta iniciar</span>' : '';
        } },
      { key: 'observaciones', label: 'Observaciones' },
      { key: '_a', label: '', render: p => `
          <div class="act-cell">
            <button class="btn btn-pink btn-sm" data-parto="${esc(p.chapeta)}">🍼 Parto</button>
            <button class="btn-icon" title="Corregir esta preñez" data-edp="${p.id}">✏️</button>
          </div>` },
    ],
    rows: activas,
    rowAttr: p => `class="row-click" data-vaca="${esc(p.chapeta)}"`,
    // En el celular: ordenadas por parto, con una barra de cuánto va la
    // gestación; el botón Parto solo en las que ya están cerca o atrasadas.
    fila: p => {
      const d = diasEntre(hoyISO(), p.fechaProbParto);
      const o = origenDe(p);
      const gest = DIAS_GESTACION[o] || 280;
      const cuando = d == null ? '' : d < 0 ? `hace ${-d} días` : d === 0 ? '¡hoy!' : `en ${d} días`;
      const preparto = p.fechaPreparto ? ' · en preparto'
        : (d != null && d >= 0 && d <= aj.diasPreparto ? ' · falta el preparto' : '');
      return {
        titulo: `<b>${esc(p.chapeta)}</b>${nombre(p.chapeta)}`,
        detalle: `parto ${fmtFecha(p.fechaProbParto)} · ${cuando}${preparto}`,
        barra: { pct: d == null ? 0 : (gest - d) / gest * 100, tono: d != null && d < 0 ? 'tarde' : (d != null && d <= 30 ? '' : 'lejos') },
        lado: d != null && d <= 30
          ? `<button class="btn btn-pink btn-sm" data-parto="${esc(p.chapeta)}">🍼 Parto</button>`
          : `<span class="muted" style="font-size:13px;">${o ? esc(ORIGEN_PRENEZ[o]) : 'origen ?'}</span>`,
      };
    },
    emptyMsg: filtro.q ? 'Ninguna preñez activa con esa búsqueda.' : 'No hay preñeces activas en este momento.',
  });

  const columnasServicio = [
    { key: 'tipo', label: 'Tipo', render: s => badge(s.tipo) },
    { key: 'chapeta', label: 'Vaca', render: s => `<b>${esc(s.chapeta)}</b>${nombre(s.chapeta)}` },
    { key: 'fecha', label: 'Fecha', render: s => fmtFecha(s.fecha) },
    { key: 'material', label: 'Toro / semen / embrión', render: s => esc([s.raza, s.material].filter(Boolean).join(' · ')) },
    { key: 'resultado', label: 'Resultado', render: s => badge(s.resultado) },
    { key: 'espera', label: '', render: s => {
        if (s.resultado === 'CERRADO') return `<span class="muted">${esc(s.cierre || '')}</span>`;
        if (s.resultado !== 'PENDIENTE') return s.fechaConfirmacion ? '<span class="muted">conf. ' + fmtFecha(s.fechaConfirmacion) + '</span>' : '';
        const d = diasEntre(s.fecha, hoyISO());
        return listoPalpar(s)
          ? '<span class="badge badge-vigente">listo para palpar</span>'
          : `<span class="muted">${d != null ? aj.diasPalpar - d + ' días para palpar' : ''}</span>`;
      } },
    { key: '_a', label: '', render: s => `
        <div class="act-cell">
          ${s.resultado === 'PENDIENTE' ? `
            <button class="btn btn-pink btn-sm" data-conf="PREÑADA" data-id="${s.id}">✅ Preñada</button>
            <button class="btn btn-ghost btn-sm" data-conf="VACÍA" data-id="${s.id}">❌ Vacía</button>` : ''}
          <button class="btn-icon" title="Corregir este servicio" data-eds="${s.id}">✏️</button>
        </div>` },
  ];
  const material = s => esc([s.raza, s.material].filter(Boolean).join(' · '));
  const tablaServicios = (rows, pend) => tablaHTML({
    columns: columnasServicio,
    rows,
    rowAttr: s => `class="row-click" data-vaca="${esc(s.chapeta)}" data-sid="${s.id}"`,
    fila: s => {
      const d = diasEntre(s.fecha, hoyISO());
      return {
        titulo: `<b>${esc(s.chapeta)}</b>${nombre(s.chapeta)} <span class="muted">· ${esc(TIPO_SERVICIO[s.tipo] || s.tipo)}</span>`,
        detalle: [fmtFecha(s.fecha), material(s), !pend && s.cierre ? esc(s.cierre) : ''].filter(Boolean).join(' · '),
        lado: pend
          ? (listoPalpar(s) ? chipEstado('Palpar', 'palpar') : `<span class="muted" style="font-size:13px;">en ${aj.diasPalpar - d} d</span>`)
          : badge(s.resultado),
      };
    },
    emptyMsg: pend ? (filtro.q ? 'Ningún servicio pendiente con esa búsqueda.' : 'No hay servicios pendientes de palpar. ✔')
      : 'No hay servicios con resultado todavía.',
  });

  const cuerpo = filtro.seg === 'palpar' ? tablaServicios(pendientes, true)
    : filtro.seg === 'historial' ? tablaServicios(historial, false) : tablaPrenadas();
  const nLista = { prenadas: activas.length, palpar: pendientes.length, historial: historial.length }[filtro.seg];

  // «En ciclo» no es una tabla: son los lotes con su línea de pasos.
  if (filtro.seg === 'ciclo') {
    el.innerHTML = `
      <div class="seg seg-claro seg-4" id="r-seg">${segs.map(([v, t]) =>
        `<button type="button" data-seg="${v}" class="${filtro.seg === v ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div class="fab-row"><button class="btn btn-ciclo" id="btn-sincronizar">🗓️ Poner vacas en ciclo</button></div>
      ${lotesHTML(state)}`;
    el.querySelector('#r-seg').addEventListener('click', e => {
      const b = e.target.closest('[data-seg]');
      if (b) { filtro.seg = b.dataset.seg; render(el, ctx); }
    });
    el.querySelector('#btn-sincronizar').onclick = () => formSincronizar(ctx);
    conectarLotes(el, ctx);
    return;
  }

  el.innerHTML = `
    <div class="seg seg-claro seg-4" id="r-seg">${segs.map(([v, t]) =>
      `<button type="button" data-seg="${v}" class="${filtro.seg === v ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="toolbar">
      <input class="search" id="r-q" type="search" placeholder="🔍 Buscar vaca por número o nombre…" value="${esc(filtro.q)}">
      ${mesHTML('r-mes', filtro.mes[filtro.seg], VERBO_MES[filtro.seg])}
      ${filtro.mes[filtro.seg] ? `<span class="cuenta-mes"><b>${nLista}</b> en ese mes</span>` : ''}
      ${tasas.length ? `<span class="tasas">Éxito: ${tasas.join(' · ')}</span>` : ''}
    </div>
    ${filtro.seg === 'prenadas' ? '<p class="nota-lista">Ordenadas por fecha de parto. La barra muestra cuánto va de la gestación.</p>' : ''}
    ${filtro.seg === 'palpar' ? `<p class="nota-lista">Los más viejos primero. Se palpa a los ${aj.diasPalpar} días del servicio. Toca uno para marcar preñada o vacía.</p>` : ''}
    ${filtro.seg === 'palpar' ? '<div class="fab-row"><button class="btn btn-ghost btn-sm" id="btn-lista-palpar">🖨️ Lista para palpar (PDF)</button></div>' : ''}
    <div class="table-wrap">${cuerpo}</div>
  `;

  el.querySelector('#r-seg').addEventListener('click', e => {
    const b = e.target.closest('[data-seg]');
    if (b) { filtro.seg = b.dataset.seg; render(el, ctx); }
  });
  const bPalpar = el.querySelector('#btn-lista-palpar');
  if (bPalpar) bPalpar.onclick = () => imprimir('palpacion-' + hoyISO(), 'Vacas sin preñar', construirListaPalpacion(ctx.state),
    { subtitulo: 'Lista para el día de palpación' });
  alTocarMes(el, 'r-mes', { valor: filtro.mes[filtro.seg],
    titulo: filtro.seg === 'prenadas' ? '¿Las que paren en qué mes?' : '¿Servicios de qué mes?',
    fechas: () => (filtro.seg === 'prenadas' ? activasTodas.map(p => p.fechaProbParto)
      : (filtro.seg === 'palpar' ? pendTodos : histTodos).map(s => s.fecha)) },
    v => { filtro.mes[filtro.seg] = v; render(el, ctx); });
  el.querySelector('#r-q').oninput = e => { filtro.q = e.target.value; redibujarSoloTabla(el, t => render(t, ctx)); };

  el.querySelectorAll('[data-edp]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const p = ctx.state.prenez.find(x => x.id === Number(b.dataset.edp));
    if (p) formEditarPrenez(p, ctx);
  }));
  el.querySelectorAll('[data-eds]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const s = ctx.state.servicios.find(x => x.id === Number(b.dataset.eds));
    if (s) formEditarServicio(s, ctx);
  }));
  el.querySelectorAll('[data-parto]').forEach(b =>
    b.addEventListener('click', e => { e.stopPropagation(); formParto(b.dataset.parto, ctx); }));
  el.querySelectorAll('[data-conf]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const s = ctx.state.servicios.find(x => x.id === Number(b.dataset.id));
    if (s) confirmarResultado(s, b.dataset.conf, ctx);
  }));
  el.querySelectorAll('[data-vaca]').forEach(tr =>
    tr.addEventListener('click', async e => {
      if (e.target.closest('button')) return;
      const s = tr.dataset.sid && ctx.state.servicios.find(x => x.id === Number(tr.dataset.sid));
      if (!s || !esFilaCelular(tr)) return abrirFichaVaca(tr.dataset.vaca, ctx);
      // En el celular, tocar un servicio abre lo que se puede hacer con él.
      const etiqueta = TIPO_SERVICIO[s.tipo] || 'servicio';
      const r = await preguntar({ titulo: `Vaca ${esc(s.chapeta)} · ${etiqueta}`, hoja: true,
        mensaje: `Del ${fmtFecha(s.fecha)}${material(s) ? ' · ' + material(s) : ''}.`,
        opciones: [
          ...(s.resultado === 'PENDIENTE' ? [
            { valor: 'PREÑADA', texto: '✅ Quedó preñada', detalle: 'se crea la preñez y se calcula el parto' },
            { valor: 'VACÍA', texto: '❌ Salió vacía' }] : []),
          { valor: 'editar', texto: '✏️ Corregir este servicio' },
          { valor: 'ver', texto: `🐄 Ver la vaca ${s.chapeta}` },
        ] });
      if (r === 'PREÑADA' || r === 'VACÍA') confirmarResultado(s, r, ctx);
      else if (r === 'editar') formEditarServicio(s, ctx);
      else if (r === 'ver') abrirFichaVaca(s.chapeta, ctx);
    }));
}

// Confirmar el resultado de un servicio (botones de la tabla o el menú del
// celular). Si la vaca ya figura preñada por otro lado, pregunta qué pasó.
async function confirmarResultado(s, resultado, ctx) {
  if (resultado === 'PREÑADA') await ponerseAlDia(ctx);
  s = ctx.state.servicios.find(x => x.id === s.id) || s;
  const etiqueta = TIPO_SERVICIO[s.tipo] || 'servicio';

  // Ya figura preñada por otro lado: no se crea una segunda preñez, se
  // pregunta qué pasó (así pasó con la 035: transferencia y toro a la vez).
  const activa = resultado === 'PREÑADA' && prenezActivaDe(ctx.state, s.chapeta);
  if (activa) {
    const o = origenDe(activa);
    const metodo = o ? ORIGEN_PRENEZ[o].toLowerCase() : '';
    const r = await preguntar({
      titulo: `⚠️ La vaca ${esc(s.chapeta)} ya figura preñada`,
      mensaje: `Está registrada preñada <b>${metodo ? 'por ' + esc(metodo) : 'sin saber todavía de qué servicio'}</b> desde el ${fmtFecha(activa.fechaPrenez)}, y ahora `
        + `confirmas la <b>${etiqueta} del ${fmtFecha(s.fecha)}</b>.<br><br><b>¿Qué pasó?</b>`,
      opciones: [
        { valor: 'esta', texto: `🔁 La preñez es de esta ${etiqueta}`,
          detalle: (metodo ? `La de ${metodo} se registró mal: ` : '') + 'se corrige la preñez que ya existe (la fecha y el parto probable se recalculan).' },
        ...((s.fecha || '') > (activa.fechaPrenez || '') ? [{ valor: 'perdio',
          texto: '💔 Perdió la anterior y quedó preñada de nuevo',
          detalle: 'La preñez anterior queda como perdida y se crea la nueva.' }] : []),
      ],
    });
    if (!r) return;
    try {
      if (r === 'esta') {
        const fpp = await reatribuirPrenez(activa, s);
        toast(`Corregido: la vaca ${s.chapeta} quedó preñada por la ${etiqueta}. Parto esperado: ${fmtFecha(fpp)}.`);
      } else {
        await perderPrenez(s.chapeta, { fecha: s.fecha, causa: 'Quedó preñada de nuevo', exceptoId: s.id });
        const x = await confirmarServicio(s, 'PREÑADA');
        celebrar({ tono: 'rosa', encabezado: 'Preñez confirmada', titulo: `¡La ${s.chapeta} está preñada!`,
          detalle: `Parto esperado el ${fmtFecha(x.fechaProbParto)}` });
      }
    } catch (err) {
      toast(err.message, 'error');
    }
    return ctx.refresh();
  }
  const msg = resultado === 'PREÑADA'
    ? `¿Confirmar que la vaca <b>${esc(s.chapeta)}</b> quedó <b>preñada</b> por la ${etiqueta} del ${fmtFecha(s.fecha)}? Se creará la preñez y se calculará la fecha de parto.`
    : `¿Marcar la ${etiqueta} de la vaca <b>${esc(s.chapeta)}</b> como <b>vacía</b> (no funcionó)?`;
  if (!(await confirmar(msg, { okLabel: resultado === 'PREÑADA' ? 'Sí, preñada' : 'Sí, vacía' }))) return;
  try {
    const r = await confirmarServicio(s, resultado);
    if (resultado === 'PREÑADA') {
      celebrar({ tono: 'rosa', encabezado: 'Preñez confirmada', titulo: `¡La ${s.chapeta} está preñada!`,
        detalle: `Parto esperado el ${fmtFecha(r.fechaProbParto)}` });
    } else {
      toast(`Servicio de la vaca ${s.chapeta} marcado como vacío.`, 'info');
    }
  } catch (err) {
    toast(err.message, 'error');
  }
  ctx.refresh();
}
