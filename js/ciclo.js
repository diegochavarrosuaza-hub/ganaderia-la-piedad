// ciclo.js — sincronización: poner vacas "en ciclo" para inseminarlas o
// transferirles embrión, y llevar la cuenta de qué toca cada día.
// Las reglas y los protocolos viven en logic.js; aquí va lo que se ve.
import { esc, fmtFecha, hoyISO, addDias, diasEntre } from './util.js';
import { formModal, preguntar, toast, celebrar } from './ui.js';
import * as logic from './logic.js';

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];
// "miércoles 11 de noviembre"
export const fechaDia = iso => {
  const [a, m, d] = String(iso || '').split('-').map(Number);
  if (!a) return '—';
  return `${DIAS[new Date(a, m - 1, d).getDay()]} ${d} de ${MESES[m - 1]}`;
};
const cuando = dias => (dias == null ? '' : dias === 0 ? 'es hoy' : dias === 1 ? 'es mañana'
  : dias > 1 ? `en ${dias} días` : dias === -1 ? 'era ayer' : `era hace ${-dias} días`);
const hora12 = d => {
  const h = d.getHours(), m = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 || 12}:${m} ${h < 12 ? 'a. m.' : 'p. m.'}`;
};
const horaTexto = hhmm => { const [h, m] = hhmm.split(':').map(Number); return hora12(new Date(2000, 0, 1, h, m)); };
const lista = cs => cs.map(esc).join(' · ');
const nVacas = n => (n === 1 ? '1 vaca' : n + ' vacas');
const CHULO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7"/></svg>';

// Para la hoja de vida y la lista de vacas: "sigue: retirar el dispositivo el 11/11".
export function textoCiclo(r) {
  if (!r || !r.paso) return 'en ciclo';
  return `sigue: ${r.paso.que.toLowerCase()} el ${fmtFecha(r.paso.fecha)}`;
}

// ── Registrar: poner vacas en ciclo ───────────────────────────────
export function formSincronizar(ctx, { chapetas = [] } = {}) {
  const { state } = ctx;
  const hoy = hoyISO();
  const porChapeta = (a, b) => String(a.v.chapeta).localeCompare(String(b.v.chapeta), 'es', { numeric: true });
  const candidatas = state.vacas.filter(v => v.estado === 'ACTIVA' && !logic.esToro(v))
    .map(v => ({ v, r: logic.estadoReproductivo(state, v), dias: v.ultimoParto ? diasEntre(v.ultimoParto, hoy) : null }))
    .filter(x => x.r.estado !== 'PREÑADA' && x.r.estado !== 'EN_CICLO').sort(porChapeta);
  if (!candidatas.length) return toast('No hay vacas vacías para poner en ciclo: todas están preñadas o ya en ciclo.', 'info');

  const nombre = v => v.chapeta + (v.nombre ? ' · ' + v.nombre : '');
  const op = (x, extra = '') => ({ value: x.v.chapeta, label: nombre(x.v) + extra });
  // Agrupadas para que no se cuele una recién parida ni una que puede estar preñada.
  const listas = candidatas.filter(x => x.r.estado !== 'ESPERANDO' && (x.dias == null || x.dias >= 60));
  const recien = candidatas.filter(x => x.r.estado !== 'ESPERANDO' && x.dias != null && x.dias < 60);
  const sinPalpar = candidatas.filter(x => x.r.estado === 'ESPERANDO');
  const grupos = [
    { titulo: '🐄 Vacías', opciones: listas.map(x => op(x)) },
    { titulo: '🍼 Paridas hace menos de 60 días', opciones: recien.map(x => op(x, ` (${x.dias} d)`)) },
    { titulo: '🩺 Con servicio sin palpar: palpar antes', opciones: sinPalpar.map(x => op(x, ` (hace ${x.r.diasServicio} d)`)) },
  ];
  const opciones = para => logic.protocolosPara(para).map(p => ({ value: p.clave, label: p.nombre }));

  formModal({
    title: '🗓️ Poner vacas en ciclo',
    submitLabel: 'Guardar',
    fields: [
      { name: 'para', label: '¿Para qué las sincronizan?', type: 'select', value: 'IA', options: [
        { value: 'IA', label: '💉 Para inseminar' }, { value: 'TE', label: '🔬 Para transferir embrión' }] },
      { name: 'fecha', label: 'Día que empezaron (les pusieron el dispositivo)', type: 'date', required: true, value: hoy },
      { name: 'protocolo', label: 'Protocolo', type: 'select', value: 'conv8', options: opciones('IA'),
        help: 'Si no sabes cuál es, deja el primero: es el más usado. Las fechas se pueden cambiar después.' },
      { name: 'fechaServicio', label: 'Día del servicio', type: 'date', grupo: 'libre', value: addDias(hoy, 10) },
      { name: 'vacas', label: '¿A cuáles vacas?', type: 'checks', grupos, value: chapetas },
      { name: 'notas', label: 'Notas (veterinario, productos, dosis…)', type: 'textarea' },
    ],
    afterRender(form) {
      const para = form.querySelector('[name="para"]'), prot = form.querySelector('[name="protocolo"]');
      const fecha = form.querySelector('[name="fecha"]'), fServ = form.querySelector('[name="fechaServicio"]');
      const filaLibre = form.querySelector('[data-grupo="libre"]');
      const previa = document.createElement('div');
      previa.className = 'cl-previa';
      prot.closest('.f-row').after(previa);
      const pintar = () => {
        const p = logic.PROTOCOLOS[prot.value] || {};
        filaLibre.style.display = p.libre ? '' : 'none';
        fServ.previousElementSibling.firstChild.textContent = para.value === 'TE' ? 'Día de la transferencia' : 'Día de la inseminación';
        const pasos = fecha.value ? logic.pasosProtocolo(prot.value, fecha.value, fServ.value) : [];
        previa.innerHTML = pasos.length ? `<b class="cl-previa-tit">Así queda el calendario</b>${pasos.map(x => `
          <div class="cl-previa-paso"><span>Día ${x.dia}</span><div><b>${esc(x.que)}</b>
          <small>${fechaDia(x.fecha)}${x.nota ? ' · ' + esc(x.nota) : ''}</small></div></div>`).join('')}` : '';
      };
      para.addEventListener('change', () => {
        prot.innerHTML = opciones(para.value).map(o => `<option value="${o.value}">${esc(o.label)}</option>`).join('');
        fServ.value = addDias(fecha.value || hoy, para.value === 'TE' ? 17 : 10);
        pintar();
      });
      [prot, fecha, fServ].forEach(x => x.addEventListener('change', pintar));
      pintar();
    },
    async onSubmit(v) {
      if (!v.vacas.length) throw new Error('Marca al menos una vaca.');
      const libre = (logic.PROTOCOLOS[v.protocolo] || {}).libre;
      if (libre && (!v.fechaServicio || v.fechaServicio <= v.fecha)) throw new Error('El día del servicio debe ser después del día que empezaron.');
      const lote = await logic.crearSincronizacion({ para: v.para, protocolo: v.protocolo, fechaInicio: v.fecha,
        vacas: v.vacas, notas: v.notas, fechaServicio: libre ? v.fechaServicio : '' });
      const sigue = logic.pasoSiguiente(lote);
      ctx.refresh();
      celebrar({ tono: 'morado', papelitos: false, encabezado: 'Quedaron en ciclo',
        titulo: nVacas(v.vacas.length) + ' en ciclo',
        detalle: sigue ? `Sigue: ${esc(sigue.que.toLowerCase())}<br>el ${fechaDia(sigue.fecha)}` : '',
        nota: 'La app avisa en Inicio la víspera y el día de cada paso.',
        accion: { texto: 'Ver el lote', run: () => ctx.nav('reproduccion', { seg: 'ciclo' }) } });
    },
  });
}

// ── Los lotes en curso, con su línea de pasos ─────────────────────
export function lotesHTML(state) {
  const lotes = logic.lotesActivos(state);
  if (!lotes.length) {
    return `<div class="cl-vacio"><b>Ninguna vaca está en ciclo.</b>
      <span>Cuando sincronicen vacas para inseminar o transferir, anótalo aquí: la app calcula el día del retiro y el del servicio, y avisa cuando toca.</span></div>`;
  }
  const hoy = hoyISO();
  return lotes.map(({ lote, vacas }) => {
    const total = Math.max(1, ...lote.pasos.map(p => p.dia));
    const dia = diasEntre(lote.fechaInicio, hoy) ?? 0;
    const sigue = logic.pasoSiguiente(lote);
    const ventana = logic.ventanaServicio(lote);
    const pasos = lote.pasos.map((p, i) => {
      const esSigue = sigue && sigue.idx === i;
      const cls = p.hecho ? 'hecho' : p.tipo === 'calor' ? 'info' : esSigue ? 'sigue' : 'falta';
      let det;
      if (p.hecho) det = `${fechaDia(p.fechaHecho || p.fecha)} · hecho${p.hora ? ' a las ' + horaTexto(p.hora) : ''}`;
      else {
        const d = diasEntre(hoy, p.fecha);
        det = `${fechaDia(p.fecha)}${p.tipo === 'calor' ? '' : ' · ' + (d < 0 && esSigue ? '<b class="cl-tarde">' + cuando(d) + '</b>' : cuando(d))}`;
        if (p.tipo === 'servicio' && ventana) det += `<br><b>entre las ${hora12(ventana.desde)} y las ${hora12(ventana.hasta)}</b>`;
        else if (p.nota) det += `<br>${esc(p.nota)}`;
      }
      const boton = !esSigue ? '' : p.tipo === 'servicio'
        ? `<button type="button" class="btn btn-ciclo" data-cl-servir>${lote.para === 'TE' ? '🔬 Registrar la transferencia' : '💉 Registrar la inseminación'}</button>`
        : `<button type="button" class="btn btn-ciclo" data-cl-hecho="${i}">✅ Ya se hizo</button>`;
      return `<div class="cl-paso ${cls}"><span class="cl-punto">${p.hecho ? CHULO : ''}</span>
        <div><b>Día ${p.dia} · ${esc(p.que)}</b><span>${det}</span>${boton}</div></div>`;
    }).join('');
    return `<div class="cl-lote" data-lote="${lote.id}">
      <div class="cl-head">
        <div class="cl-tit"><b>Lote del ${fechaDia(lote.fechaInicio).replace(/^\S+ /, '')}</b>
          <span class="cl-dia">${dia > total ? 'Día ' + dia : `Día ${Math.max(0, dia)} de ${total}`}</span></div>
        <div class="cl-sub">Para ${logic.NOMBRE_PARA[lote.para]} · ${nVacas(vacas.length)}: ${lista(vacas)}</div>
        <div class="cl-avance"><i style="width:${Math.max(4, Math.min(100, dia / total * 100))}%"></i></div>
      </div>
      <div class="cl-pasos">${pasos}</div>
      ${lote.notas ? `<div class="cl-notas">📝 ${esc(lote.notas)}</div>` : ''}
      <div class="cl-pie"><button type="button" class="btn btn-ghost btn-sm" data-cl-menu>⋯ Opciones del lote</button></div>
    </div>`;
  }).join('');
}

export function conectarLotes(el, ctx) {
  const loteDe = nodo => {
    const id = Number(nodo.closest('[data-lote]').dataset.lote);
    return (ctx.state.sincronizaciones || []).find(l => l.id === id);
  };
  el.querySelectorAll('[data-cl-hecho]').forEach(b => b.addEventListener('click', () => {
    const lote = loteDe(b);
    if (lote) marcarPaso(lote, Number(b.dataset.clHecho), ctx);
  }));
  el.querySelectorAll('[data-cl-servir]').forEach(b => b.addEventListener('click', () => {
    const lote = loteDe(b);
    if (lote) formServirLote(lote, ctx);
  }));
  el.querySelectorAll('[data-cl-menu]').forEach(b => b.addEventListener('click', () => {
    const lote = loteDe(b);
    if (lote) menuLote(lote, ctx);
  }));
}

async function anotarPaso(lote, idx, datos, ctx) {
  await logic.marcarPasoCiclo(lote, idx, datos);
  const sigue = logic.pasoSiguiente(lote);
  toast(`${lote.pasos[idx].que}: anotado.${sigue ? ` Sigue: ${sigue.que.toLowerCase()} el ${fechaDia(sigue.fecha)}.` : ''}`);
  ctx.refresh();
}

function marcarPaso(lote, idx, ctx) {
  const p = lote.pasos[idx];
  const hoy = hoyISO();
  // Del retiro se pregunta la hora: de ella sale la hora de la inseminación.
  if (p.tipo !== 'retiro') return anotarPaso(lote, idx, { fecha: p.fecha > hoy ? p.fecha : hoy }, ctx);
  const ya = new Date();
  formModal({
    title: `✅ ${esc(p.que)}`,
    submitLabel: 'Anotar',
    fields: [
      { name: 'fecha', label: '¿Qué día lo hicieron?', type: 'date', required: true, value: hoy, half: true },
      { name: 'hora', label: '¿A qué hora?', type: 'time', half: true,
        value: `${String(ya.getHours()).padStart(2, '0')}:${String(ya.getMinutes()).padStart(2, '0')}`,
        help: 'Con la hora, la app dice entre qué horas se insemina.' },
    ],
    onSubmit: v => anotarPaso(lote, idx, { fecha: v.fecha, hora: v.hora }, ctx),
  });
}

function formServirLote(lote, ctx) {
  const esTE = lote.para === 'TE';
  const vacas = logic.vacasEnCiclo(ctx.state, lote);
  formModal({
    title: esTE ? '🔬 Transferencia del lote' : '💉 Inseminación del lote',
    submitLabel: esTE ? 'Registrar transferencias' : 'Registrar inseminaciones',
    fields: [
      { name: 'fecha', label: esTE ? 'Día de la transferencia' : 'Día de la inseminación', type: 'date', required: true, value: hoyISO() },
      { name: 'vacas', label: esTE ? '¿A cuáles se les transfirió? (las que tenían cuerpo lúteo)' : '¿A cuáles inseminaron?',
        type: 'checks', options: vacas, value: vacas,
        help: 'Quita las que no. Las demás quedan anotadas como servicio pendiente de palpar.' },
      { name: 'material', label: esTE ? 'Tipo de embrión' : 'Tipo de semen', half: true, placeholder: esTE ? 'Plus x Plus…' : 'Sexado, convencional…' },
      { name: 'raza', label: esTE ? 'Raza / toro donante' : 'Raza del semen', half: true, placeholder: esTE ? 'Bronco…' : 'Gyr, Holstein…' },
    ],
    async onSubmit(v) {
      if (!v.vacas.length) throw new Error('Marca al menos una vaca.');
      await logic.servirLote(ctx.state, lote, { fecha: v.fecha, chapetas: v.vacas, material: v.material, raza: v.raza });
      ctx.refresh();
      const n = v.vacas.length, aj = logic.ajustes(ctx.state);
      celebrar({ tono: 'morado', encabezado: esTE ? 'Transferencias registradas' : 'Lote inseminado',
        titulo: esTE ? `${n} embrion${n === 1 ? '' : 'es'} transferido${n === 1 ? '' : 's'}` : `${nVacas(n)} inseminada${n === 1 ? '' : 's'}`,
        detalle: lista(v.vacas),
        nota: `Se pueden palpar desde el ${fmtFecha(addDias(v.fecha, aj.diasPalpar))}. Lo normal es que quede preñada más o menos 1 de cada 2.`,
        accion: { texto: 'Ver las que faltan por palpar', run: () => ctx.nav('reproduccion', { seg: 'palpar' }) } });
    },
  });
}

async function menuLote(lote, ctx) {
  const vacas = logic.vacasEnCiclo(ctx.state, lote);
  const r = await preguntar({ titulo: `Lote del ${fmtFecha(lote.fechaInicio)}`, hoja: true, opciones: [
    { valor: 'fechas', texto: '✏️ Cambiar las fechas', detalle: 'si el veterinario movió el retiro o el servicio' },
    { valor: 'sacar', texto: '➖ Sacar una vaca del lote', detalle: 'se le cayó el dispositivo, se enfermó…' },
    { valor: 'cancelar', texto: '🗑️ Cancelar el lote', peligro: true },
  ] });
  if (r === 'fechas') {
    const pendientes = lote.pasos.map((p, i) => ({ p, i })).filter(x => !x.p.hecho);
    return formModal({
      title: '✏️ Cambiar las fechas',
      fields: pendientes.map(({ p, i }) => ({ name: 'f' + i, label: p.que, type: 'date', required: true, value: p.fecha })),
      async onSubmit(v) {
        const fechas = {};
        pendientes.forEach(({ i }) => { fechas[i] = v['f' + i]; });
        await logic.cambiarFechasCiclo(lote, fechas);
        toast('Fechas del lote cambiadas.');
        ctx.refresh();
      },
    });
  }
  if (r === 'sacar') {
    const c = await preguntar({ titulo: '¿Cuál vaca sale del lote?', hoja: true, opciones: vacas.map(x => ({ valor: x, texto: '🐄 ' + x })) });
    if (!c) return;
    const m = await preguntar({ titulo: `¿Por qué sale la ${esc(c)}?`, hoja: true, opciones: [
      { valor: 'Se le cayó el dispositivo', texto: 'Se le cayó el dispositivo' },
      { valor: 'Se enfermó o no estaba apta', texto: 'Se enfermó o no estaba apta' },
      { valor: 'Otro motivo', texto: 'Otro motivo' },
    ] });
    if (!m) return;
    await logic.sacarDelCiclo(lote, c, m);
    toast(`La vaca ${c} salió del lote.`, 'info');
    return ctx.refresh();
  }
  if (r === 'cancelar') {
    const q = await preguntar({ titulo: '¿Cancelar este lote?', mensaje: `${nVacas(vacas.length)}: ${lista(vacas)}`, opciones: [
      { valor: 'suspendido', texto: 'Se suspendió el protocolo', detalle: 'las vacas vuelven a figurar vacías' },
      { valor: 'error', texto: 'Lo registré por error', detalle: 'se borra el lote', peligro: true },
    ] });
    if (!q) return;
    await logic.cancelarCiclo(lote, { borrar: q === 'error' });
    toast('Lote cancelado.', 'info');
    ctx.refresh();
  }
}
