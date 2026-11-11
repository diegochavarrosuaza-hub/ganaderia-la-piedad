// fichas.js — hojas de vida de vacas y terneros (modal grande con historial)
import { fmtFecha, fmtMoney, fmtNum, esc, edadTexto } from './util.js';
import { openModal, closeModal, badge } from './ui.js';
import * as logic from './logic.js';
import { sparkline } from './charts.js';
import * as forms from './forms.js';
import { imprimir, imprimirFicha, construirHojaVidaVaca } from './print.js';
import * as fotos from './fotos.js';
import { formSincronizar, textoCiclo } from './ciclo.js';

export function abrirFichaVaca(chapeta, ctx) {
  const { state } = ctx;
  const vaca = logic.vacaDe(state, chapeta);
  if (!vaca) return;

  const prenezActiva = logic.prenezActivaDe(state, chapeta);
  const servicios = logic.serviciosDe(state, chapeta);
  const preneces = logic.prenecesDe(state, chapeta);
  const crias = logic.criasDe(state, chapeta);
  const todosEventos = logic.eventosDe(state, chapeta);
  const eventos = todosEventos.slice(0, 12);
  const activa = vaca.estado === 'ACTIVA';

  // Solo se ofrece lo que tiene sentido en el estado actual de la vaca: una
  // preñada no se insemina, y una que espera palpación no "registra preñez"
  // a mano sino el resultado de la palpación.
  const pendientes = servicios.filter(s => s.resultado === 'PENDIENTE');
  const principales = [];
  if (activa && !logic.esToro(vaca)) {
    if (prenezActiva) {
      principales.push(`<button class="btn btn-pink btn-sm" data-f="parto">🍼 Registrar parto</button>`);
      if (!prenezActiva.fechaPreparto) principales.push(`<button class="btn btn-warn btn-sm" data-f="preparto">🌾 Empezó preparto</button>`);
      principales.push(`<button class="btn btn-ghost btn-sm" data-f="perdida">💔 Perdió la cría</button>`);
    } else {
      principales.push(pendientes.length
        ? `<button class="btn btn-pink btn-sm" data-f="palpar">🩺 Palpación</button>`
        : `<button class="btn btn-pink btn-sm" data-f="prenez">🤰 Ya está preñada</button>`);
      // Aunque no figure preñada, si parió se registra: la app pregunta de qué preñez venía.
      principales.push(`<button class="btn btn-pink btn-sm" data-f="parto">🍼 Parió</button>`);
      principales.push(`<button class="btn btn-warn btn-sm" data-f="mn">🐂 Monta con toro</button>`);
      if (!logic.cicloDe(state, chapeta)) principales.push(`<button class="btn btn-ciclo btn-sm" data-f="ciclo">🗓️ Poner en ciclo</button>`);
      principales.push(`<button class="btn btn-blue btn-sm" data-f="ia">💉 Inseminar</button>`);
      principales.push(`<button class="btn btn-blue btn-sm" data-f="te">🔬 Transferencia</button>`);
    }
  }
  const secundarias = [
    activa ? `<button class="btn btn-ghost btn-sm" data-f="vacuna">💉 Vacuna / tratamiento</button>` : '',
    `<button class="btn btn-ghost btn-sm" data-f="editar">✏️ Editar</button>`,
    `<button class="btn btn-ghost btn-sm" data-f="pdf">🖨️ PDF</button>`,
    activa ? `<button class="btn btn-ghost btn-sm" data-f="vender">💰 Vender</button>` : '',
    activa ? `<button class="btn btn-ghost btn-sm" data-f="fallecer">🕊️ Falleció</button>` : '',
  ];
  const acciones = (principales.length ? `<div class="fab-row fab-principal">${principales.join('')}</div>` : '')
    + `<div class="fab-row">${secundarias.filter(Boolean).join('')}</div>`;

  const cuerpo = `
      <div class="ficha-top">
      <!--foto-->${fotos.avatarHTML(state, vaca, { editable: true })}<!--/foto-->
      <div class="ficha-head">
        <span class="ficha-id">${logic.esToro(vaca) ? '🐂 ' : 'Chapeta '}${esc(vaca.chapeta)}</span>
        ${vaca.nombre ? `<span class="ficha-nombre">${esc(vaca.nombre)}</span>` : ''}
        ${badge(vaca.estado)}
        ${vaca.genetica ? `<span class="muted">Genética: ${esc(vaca.genetica)}</span>` : ''}
      </div>
      </div>
      <div class="ficha-datos">
        <div class="fd"><b>Código</b>${esc(vaca.codigo) || '—'}</div>
        <div class="fd"><b>Nacimiento</b>${fmtFecha(vaca.fechaNac)} (${edadTexto(vaca.fechaNac)})</div>
        <div class="fd"><b>Último parto</b>${fmtFecha(vaca.ultimoParto)}</div>
        <div class="fd"><b>Cría actual</b>${esc(vaca.criaActual) || '—'}</div>
        ${prenezActiva ? `<div class="fd"><b>Parto probable</b>🍼 ${fmtFecha(prenezActiva.fechaProbParto)}</div>` : ''}
        ${(() => {
          const r = logic.estadoReproductivo(state, vaca);
          if (r.estado === 'EN_CICLO') return `<div class="fd"><b>Reproducción</b>🗓️ en ciclo · ${esc(textoCiclo(r))}</div>`;
          if (r.estado === 'SIN_SERVICIO') return `<div class="fd"><b>Reproducción</b>⏰ ${r.diasVacia} días sin servicio</div>`;
          if (r.estado === 'ESPERANDO') return `<div class="fd"><b>Reproducción</b>⏳ esperando confirmación (${r.diasServicio} d)</div>`;
          if (r.estado === 'DESCANSO') return `<div class="fd"><b>Reproducción</b>descansando (${r.diasVacia} d posparto)</div>`;
          return '';
        })()}
        ${vaca.fechaSalida ? `<div class="fd"><b>Fecha salida</b>${fmtFecha(vaca.fechaSalida)}</div>` : ''}
      </div>
      ${acciones}

      <div class="hint hint-sm">✏️ Toca cualquier línea del historial para corregirla o borrarla.</div>

      ${seccion('🍼 Crías registradas', crias.map(c => fila('cria', `data-nombre="${esc(c.nombre)}"`, `
          <span class="hist-fecha">${fmtFecha(c.fechaNac)}</span>
          <span><b>${esc(c.nombre)}</b> (${esc(c.sexo) || '?'}) ${c.activo ? '' : '· ' + badge(c.tipoSalida || 'NO')}</span>`,
        '↗')), 'Sin crías vinculadas a esta chapeta.')}

      ${seccion('💉 Servicios (monta, IA, TE)', servicios.map(s => fila('servicio', `data-id="${s.id}"`, `
          <span class="hist-fecha">${fmtFecha(s.fecha)}</span>
          <span>${badge(s.tipo)} ${esc([s.raza, s.material].filter(Boolean).join(' · '))}
          → ${badge(s.resultado)}${s.cierre ? ' <span class="muted">· ' + esc(s.cierre) + '</span>' : ''}</span>`)),
        'Sin servicios registrados.')}

      ${seccion('🤰 Preñeces', preneces.map(p => fila('prenez', `data-id="${p.id}"`, `
          <span class="hist-fecha">${fmtFecha(p.fechaPrenez)}</span>
          <span>${badge(p.estado)} ${origenBadge(p)} parto probable ${fmtFecha(p.fechaProbParto)}
          ${p.fechaPreparto ? '· 🌾 preparto desde ' + fmtFecha(p.fechaPreparto) : ''}
          ${p.observaciones ? '· <span class="muted">' + esc(p.observaciones) + '</span>' : ''}</span>`)),
        'Sin preñeces registradas.')}

      ${seccion('🩺 Vacunas y tratamientos', logic.tratamientosDe(state, vaca).map(filaTratamiento),
        'Sin vacunas ni tratamientos registrados.')}

      ${seccion('📋 Últimos eventos', eventos.map(filaEvento), 'Sin eventos.')}
    `;

  const modal = openModal({
    lg: true,
    title: `🐄 Hoja de vida — Vaca ${esc(vaca.chapeta)}${vaca.nombre ? ' · ' + esc(vaca.nombre) : ''}`,
    bodyHTML: cuerpo,
  });

  const acc = {
    parto: () => forms.formParto(vaca.chapeta, ctx),
    prenez: () => forms.formPrenez(vaca.chapeta, ctx),
    palpar: () => forms.formPalpacion(vaca.chapeta, ctx),
    preparto: () => forms.formPreparto(vaca.chapeta, ctx),
    perdida: () => forms.formPerdida(vaca.chapeta, ctx),
    mn: () => forms.formServicio('MN', ctx, vaca.chapeta),
    ia: () => forms.formServicio('IA', ctx, vaca.chapeta),
    te: () => forms.formServicio('TE', ctx, vaca.chapeta),
    vender: () => forms.formEstadoVaca(vaca, 'VENDIDA', ctx),
    fallecer: () => forms.formEstadoVaca(vaca, 'FALLECIDA', ctx),
    editar: () => forms.formEditarVaca(vaca, ctx),
    vacuna: () => forms.formAplicacion(ctx, { soloAnimal: vaca }),
    ciclo: () => formSincronizar(ctx, { chapetas: [vaca.chapeta] }),
  };
  modal.querySelectorAll('[data-f]').forEach(b =>
    b.addEventListener('click', () => {
      if (b.dataset.f === 'pdf') {
        // La hoja de vida en papel tiene su propio diseño (no es la ficha sin botones).
        return fotos.fotoGrande(vaca).then(foto =>
          imprimir('vaca-' + vaca.chapeta, `Hoja de vida — Vaca ${vaca.chapeta}`, construirHojaVidaVaca(state, vaca, foto || '')));
      }
      closeModal(); acc[b.dataset.f]();
    }));
  conectarEdicion(modal, ctx);
  conectarFoto(modal, vaca, ctx, () => abrirFichaVaca(vaca.chapeta, ctx));
}

export function abrirFichaTernero(nombre, ctx) {
  const { state } = ctx;
  const t = logic.terneroDe(state, nombre);
  if (!t) return;

  const pesos = logic.pesajesDe(state, t.nombre);
  const gdp = logic.gdpDe(state, t.nombre);
  const eventos = logic.eventosDe(state, t.nombre).slice(0, 10);
  const madre = logic.vacaDe(state, t.codigoMadre);

  const acciones = [
    t.activo ? `<button class="btn btn-primary btn-sm" data-f="pesar">⚖️ Pesar</button>` : '',
    // Una ternera que ya creció pasa a ser vaca y sigue su vida en Vacas.
    (t.activo && t.sexo === 'Hembra') ? `<button class="btn btn-pink btn-sm" data-f="novilla">🐄 Pasar a vaca</button>` : '',
    t.activo ? `<button class="btn btn-warn btn-sm" data-f="vender">💰 Vender</button>` : '',
    t.activo ? `<button class="btn btn-danger btn-sm" data-f="fallecer">🕊️ Falleció</button>` : '',
    t.activo ? `<button class="btn btn-ghost btn-sm" data-f="vacuna">💉 Vacuna / tratamiento</button>` : '',
    `<button class="btn btn-ghost btn-sm" data-f="editar">✏️ Editar</button>`,
    `<button class="btn btn-ghost btn-sm" data-f="pdf">🖨️ PDF</button>`,
  ].filter(Boolean).join('');

  const cuerpo = `
      <div class="ficha-top">
      <!--foto-->${fotos.avatarHTML(state, t, { editable: true })}<!--/foto-->
      <div class="ficha-head">
        <span class="ficha-id">${esc(t.nombre)}</span>
        ${badge(t.activo ? 'VIVO' : (t.tipoSalida || 'NO'))}
        <span class="muted">${esc(t.sexo) || ''}</span>
      </div>
      </div>
      <div class="ficha-datos">
        <div class="fd"><b>Nacimiento</b>${fmtFecha(t.fechaNac)} (${edadTexto(t.fechaNac)})</div>
        ${t.origen === 'COMPRADO'
          ? `<div class="fd"><b>Llegó</b>🚚 ${fmtFecha(t.fechaIngreso)}${t.procedencia ? ' de ' + esc(t.procedencia) : ''}</div>`
          : `<div class="fd"><b>Madre</b>${madre ? '🐄 Vaca ' + esc(madre.chapeta) + (madre.nombre ? ' · ' + esc(madre.nombre) : '') : (esc(t.codigoMadre) || '—')}</div>`}
        <div class="fd"><b>Último peso</b>${t.ultimoPeso ? fmtNum(t.ultimoPeso, 1) + ' kg (' + fmtFecha(t.fechaUltimoPesaje) + ')' : '—'}</div>
        <div class="fd"><b>Ganancia diaria</b>${gdp != null ? fmtNum(gdp * 1000, 0) + ' g/día' : '— (necesita 2+ pesajes)'}</div>
        ${t.genetica ? `<div class="fd"><b>Raza / genética</b>${esc(t.genetica)}</div>` : ''}
        <div class="fd"><b>Brucelosis</b>${esc(t.brucelosis) || 'No'}</div>
        ${t.fechaSalida ? `<div class="fd"><b>Salida</b>${fmtFecha(t.fechaSalida)}</div>` : ''}
      </div>
      ${t.observaciones ? `<div class="muted" style="font-size:13px; margin-bottom:8px;">${esc(t.observaciones)}</div>` : ''}
      <div class="fab-row">${acciones}</div>

      ${pesos.length >= 2 ? `
        <div class="ficha-sec"><h3>📈 Curva de crecimiento</h3>
          <div class="sparkline-wrap chart-box">${sparkline(pesos.map(p => ({ x: p.fecha, y: p.peso })), { width: 380, height: 64 })}</div>
        </div>` : ''}

      <div class="hint hint-sm">✏️ Toca cualquier línea del historial para corregirla o borrarla.</div>

      ${seccion('⚖️ Pesajes', pesos.slice().reverse().map(p => fila('pesaje', `data-id="${p.id}"`, `
          <span class="hist-fecha">${fmtFecha(p.fecha)}</span>
          <span><b>${fmtNum(p.peso, 1)} kg</b>${p.observaciones ? ' · <span class="muted">' + esc(p.observaciones) + '</span>' : ''}</span>`)),
        'Sin pesajes todavía.')}

      ${seccion('🩺 Vacunas y tratamientos', logic.tratamientosDe(state, t).map(filaTratamiento),
        'Sin vacunas ni tratamientos registrados.')}

      ${seccion('📋 Últimos eventos', eventos.map(e => fila('evento', `data-id="${e.id}"`, `
          <span class="hist-fecha">${fmtFecha(e.fecha) !== '—' ? fmtFecha(e.fecha) : (e.timestamp || '').slice(0, 10)}</span>
          <span>${esc(e.tipo)}${e.precio ? ' · ' + fmtNum(e.precio) : ''}${e.causa ? ' · ' + esc(e.causa) : ''}</span>`)),
        'Sin eventos.')}
    `;

  const modal = openModal({
    lg: true,
    title: `🐮 Hoja de vida — ${esc(t.nombre)}`,
    bodyHTML: cuerpo,
  });

  const acc = {
    pesar: () => forms.formPesaje(ctx, t.nombre),
    novilla: () => forms.formNovilla(t, ctx),
    vender: () => forms.formSalidaTernero(t, 'VENDIDO', ctx),
    fallecer: () => forms.formSalidaTernero(t, 'FALLECIDO', ctx),
    editar: () => forms.formEditarTernero(t, ctx),
    vacuna: () => forms.formAplicacion(ctx, { soloAnimal: t }),
  };
  modal.querySelectorAll('[data-f]').forEach(b =>
    b.addEventListener('click', () => {
      if (b.dataset.f === 'pdf') {
        return conFotoParaPDF(t, cuerpo).then(html =>
          imprimirFicha('ternero-' + t.nombre.toLowerCase().replace(/\s+/g, '-'), `Hoja de vida — ${t.nombre}`, html));
      }
      closeModal(); acc[b.dataset.f]();
    }));
  conectarEdicion(modal, ctx);
  conectarFoto(modal, t, ctx, () => abrirFichaTernero(t.nombre, ctx));
}

// Tocar la foto (o el ícono, si no tiene) abre la foto para verla o cambiarla,
// y al terminar vuelve a la misma hoja de vida.
function conectarFoto(modal, animal, ctx, volver) {
  const el = modal.querySelector('[data-foto]');
  if (el) el.onclick = () => { closeModal(); fotos.abrirFoto(animal, ctx, { volver }); };
}

// En el PDF va la foto grande en vez del circulito.
async function conFotoParaPDF(animal, html) {
  const g = await fotos.fotoGrande(animal);
  return g ? html.replace(/<!--foto-->[\s\S]*?<!--\/foto-->/, `<img class="print-foto" src="${g}" alt="">`) : html;
}

// Una vacuna o tratamiento en la hoja de vida.
function filaTratamiento(t) {
  const pendiente = t.fechaReaplicar && t.estado !== 'HECHO';
  return fila('tratamiento', `data-id="${t.id}"`, `
          <span class="hist-fecha">${fmtFecha(t.fecha)}</span>
          <span><b>${esc(t.producto)}</b>${pendiente ? ` · refuerzo ${fmtFecha(t.fechaReaplicar)}` : ''}${t.notas ? ' · <span class="muted">' + esc(t.notas) + '</span>' : ''}</span>`);
}

// Una línea de la bitácora en el historial (pantalla y PDF).
function filaEvento(e) {
  return fila('evento', `data-id="${e.id}"`, `
          <span class="hist-fecha">${fmtFecha(e.fecha) !== '—' ? fmtFecha(e.fecha) : (e.timestamp || '').slice(0, 10)}</span>
          <span>${esc(e.tipo)}${e.precio ? ' · ' + fmtMoney(e.precio) : ''}${e.causa ? ' · ' + esc(e.causa) : ''}</span>`);
}

function seccion(titulo, items, vacio) {
  return `<div class="ficha-sec"><h3>${titulo}</h3>
    <div class="hist-list">${items.length ? items.join('') : `<div class="empty-note">${esc(vacio)}</div>`}</div>
  </div>`;
}

// Cada línea del historial se puede tocar para corregirla o borrarla.
function fila(tipo, attrs, interior, icono = '✏️') {
  return `<div class="hist-item hist-ed" data-ed="${tipo}" ${attrs}>${interior}
    <button class="hist-lapiz" type="button" title="Tocar para corregir">${icono}</button>
  </div>`;
}

// Cómo quedó preñada: antes solo se escribía en las observaciones, por eso las
// preñeces viejas se deducen del texto (logic.origenDe).
function origenBadge(p) {
  const o = logic.origenDe(p);
  return o ? badge(logic.ORIGEN_PRENEZ[o]) : '';
}

// Abre el formulario de corrección que corresponda a la línea tocada.
function conectarEdicion(modal, ctx) {
  modal.querySelectorAll('[data-ed]').forEach(linea => linea.addEventListener('click', () => {
    const tipo = linea.dataset.ed;
    if (tipo === 'cria') { closeModal(); return abrirFichaTernero(linea.dataset.nombre, ctx); }

    const id = Number(linea.dataset.id);
    const store = { servicio: 'servicios', prenez: 'prenez', evento: 'eventos', pesaje: 'pesajes', tratamiento: 'tratamientos' }[tipo];
    const registro = store && ctx.state[store].find(x => x.id === id);
    if (!registro) return;

    const abrir = {
      servicio: forms.formEditarServicio,
      prenez: forms.formEditarPrenez,
      evento: forms.formEditarEvento,
      pesaje: forms.formEditarPesaje,
      tratamiento: forms.formEditarAplicacion,
    }[tipo];
    closeModal();
    abrir(registro, ctx);
  }));
}
