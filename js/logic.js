// logic.js — reglas del negocio (portadas del Apps Script original y ampliadas)
import * as db from './db.js';
import { hoyISO, addDias, diasEntre, mesKey, ultimosMeses, toDate } from './util.js';

export const DIAS_GESTACION = { IA: 280, TE: 273, MN: 280 };
// Nombre legible de cada tipo de servicio
export const TIPO_SERVICIO = { IA: 'inseminación', TE: 'transferencia', MN: 'monta natural' };
// De dónde viene una preñez. Antes la monta con toro era solo una nota escrita;
// ahora se guarda clasificada, que es lo que permite medir qué funciona mejor.
export const ORIGEN_PRENEZ = { MN: 'Monta con toro', IA: 'Inseminación', TE: 'Transferencia' };
// Días antes del parto en que la vaca entra a preparto (dieta y manejo especial).
export const DIAS_PREPARTO = 45;

// ── Ajustes de la finca (personalizables desde Respaldo → Ajustes) ──
// Los valores de aquí son los de partida; lo que se guarde en el store
// 'ajustes' manda y viaja entre dispositivos con la sincronización.
export const AJUSTES_DEFECTO = {
  finca: 'Ganadería La Piedad',
  esperaPosparto: 90,   // días de descanso tras parir antes de contar "sin servicio"
  diasPalpar: 45,       // días después del servicio para poder confirmar la preñez
  diasPreparto: 45,     // días antes del parto para avisar que toca preparto
  diasAvisoParto: 60,   // con cuántos días de anticipación avisar los partos
};
export function ajustes(state) {
  const guardado = state && state.ajustes && state.ajustes[0];
  const a = { ...AJUSTES_DEFECTO };
  for (const k of Object.keys(AJUSTES_DEFECTO)) {
    if (!guardado || guardado[k] === '' || guardado[k] == null) continue;
    a[k] = typeof AJUSTES_DEFECTO[k] === 'number' ? (Number(guardado[k]) || AJUSTES_DEFECTO[k]) : guardado[k];
  }
  return a;
}
export async function guardarAjustes(state, cambios) {
  const actual = state.ajustes && state.ajustes[0];
  if (actual) { Object.assign(actual, cambios); return db.put('ajustes', actual); }
  return db.add('ajustes', { ...cambios });
}

// Las preñeces registradas antes de esta versión no tienen 'origen' guardado:
// se deduce del texto que se escribió en observaciones.
export function origenDe(p) {
  // Si alguien eligió "todavía no se sabe" (origen vacío), se respeta: adivinar
  // por el texto diría mal, porque esa nota suele nombrar las dos opciones.
  if (p.origen != null) return p.origen;
  const o = String(p.observaciones || '').toLowerCase();
  if (o.includes('transferencia') || o.includes('embri')) return 'TE';
  if (o.includes('inseminaci')) return 'IA';
  if (o.includes('toro') || o.includes('monta')) return 'MN';
  return '';
}

// ── Log de eventos ────────────────────────────────────────────────
export function registrarEvento(categoria, refId, tipo, extra = {}) {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  const timestamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  return db.add('eventos', {
    timestamp,
    categoria, refId: String(refId ?? ''), tipo,
    fecha: extra.fecha || '',
    precio: extra.precio != null && extra.precio !== '' ? Number(extra.precio) : null,
    causa: extra.causa || '',
  });
}

// ── Preñez ────────────────────────────────────────────────────────
export function prenezActivaDe(state, chapeta) {
  return state.prenez.find(p => p.chapeta === String(chapeta) && p.estado === 'PREÑADA');
}

export async function crearPrenez({ chapeta, fechaPrenez, origen = 'MN', dias, observaciones = '',
                                   fechaPreparto = '', fechaProbParto = '', servicioUid = '' }) {
  chapeta = String(chapeta).trim();
  if (!chapeta) throw new Error('Falta la chapeta de la vaca.');
  const prenez = await db.all('prenez');
  const ya = prenez.find(p => p.chapeta === chapeta && p.estado === 'PREÑADA');
  if (ya) {
    throw new Error(`La vaca ${chapeta} ya está registrada preñada desde el ${fechaCorta(ya.fechaPrenez)}`
      + ' (quizá desde otro aparato). Si es otra preñez, corrige primero la que ya existe.');
  }
  const fp = fechaPrenez || hoyISO();
  const gest = Number(dias) || DIAS_GESTACION[origen] || 280;
  // La fecha de parto se calcula sola, salvo que nos la den (vaca comprada preñada).
  const fpp = fechaProbParto || addDias(fp, gest);
  await db.add('prenez', {
    chapeta, fechaPrenez: fp, fechaProbParto: fpp, origen,
    fechaPreparto, observaciones, estado: 'PREÑADA', servicioUid,
  });
  await refrescarPrenezEnVaca(chapeta);
  await registrarEvento('VACA', chapeta, 'PREÑEZ',
    { fecha: fp, causa: [ORIGEN_PRENEZ[origen], observaciones].filter(Boolean).join(' — ') });
  return fpp;
}

// Deja en la vaca la fecha de la preñez que esté activa (o la borra si no hay).
// Se llama después de crear, editar o eliminar una preñez para que la ficha de
// la vaca nunca quede mostrando una preñez que ya no existe.
async function refrescarPrenezEnVaca(chapeta) {
  const vacas = await db.all('vacas');
  const vaca = vacas.find(v => v.chapeta === String(chapeta));
  if (!vaca) return;
  const activa = (await db.all('prenez'))
    .find(p => p.chapeta === String(chapeta) && p.estado === 'PREÑADA');
  vaca.fechaPrenez = activa ? activa.fechaPrenez : '';
  vaca.fechaProbParto = activa ? activa.fechaProbParto : '';
  await db.put('vacas', vaca);
}

// ── Correcciones: editar o eliminar lo ya registrado ──────────────
// Todo lo que la app anota se puede corregir; si no, un dato mal metido
// se queda para siempre y la gente deja de confiar en la app.
export async function actualizarPrenez(prenez, cambios) {
  const estadoAntes = prenez.estado;
  // Volver a "preñada" una preñez vieja no puede dejar a la vaca con dos.
  if (cambios.estado === 'PREÑADA' && estadoAntes !== 'PREÑADA') await sinOtraActiva(prenez.chapeta, prenez.id);
  Object.assign(prenez, cambios);
  await db.put('prenez', prenez);
  await refrescarPrenezEnVaca(prenez.chapeta);
  if (estadoAntes !== prenez.estado) {
    await registrarEvento('VACA', prenez.chapeta, 'CORRECCIÓN',
      { fecha: prenez.fechaPrenez, causa: `Preñez: ${estadoAntes} → ${prenez.estado}` });
  }
}

export async function eliminarPrenez(prenez) {
  await db.del('prenez', prenez.id);
  await refrescarPrenezEnVaca(prenez.chapeta);
  await registrarEvento('VACA', prenez.chapeta, 'CORRECCIÓN',
    { fecha: prenez.fechaPrenez, causa: 'Se eliminó la preñez del ' + prenez.fechaPrenez });
}

export async function actualizarServicio(servicio, cambios) {
  Object.assign(servicio, cambios);
  await db.put('servicios', servicio);
}

export async function eliminarServicio(servicio) {
  await db.del('servicios', servicio.id);
  await registrarEvento('VACA', servicio.chapeta, 'CORRECCIÓN',
    { fecha: servicio.fecha,
      causa: `Se eliminó la ${TIPO_SERVICIO[servicio.tipo] || 'servicio'} del ${servicio.fecha}` });
}

export async function actualizarEvento(evento, cambios) {
  Object.assign(evento, cambios);
  await db.put('eventos', evento);
}

// Los eventos son la bitácora: borrar uno no deja rastro a propósito
// (si dejara rastro, borrar el rastro crearía otro, sin fin).
export function eliminarEvento(evento) {
  return db.del('eventos', evento.id);
}

export async function actualizarPesaje(pesaje, cambios) {
  const nombreAntes = pesaje.nombre;
  Object.assign(pesaje, cambios);
  if (pesaje.peso != null) pesaje.peso = Number(pesaje.peso);
  await db.put('pesajes', pesaje);
  await recalcularUltimoPeso(nombreAntes);
  if (pesaje.nombre !== nombreAntes) await recalcularUltimoPeso(pesaje.nombre);
}

export async function eliminarPesaje(pesaje) {
  await db.del('pesajes', pesaje.id);
  await recalcularUltimoPeso(pesaje.nombre);
}

// El "último peso" del ternero es un resumen de sus pesajes: si se edita o se
// borra uno, hay que volver a sacarlo o el ternero queda con un peso fantasma.
export async function recalcularUltimoPeso(nombre) {
  const clave = String(nombre || '').trim().toLowerCase();
  const terneros = await db.all('terneros');
  const t = terneros.find(x => x.nombre.trim().toLowerCase() === clave);
  if (!t) return;
  const suyos = (await db.all('pesajes'))
    .filter(p => String(p.nombre || '').trim().toLowerCase() === clave)
    .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
  const ultimo = suyos[suyos.length - 1];
  t.ultimoPeso = ultimo ? Number(ultimo.peso) : null;
  t.fechaUltimoPesaje = ultimo ? ultimo.fecha : '';
  await db.put('terneros', t);
}

// ── Servicios (monta / inseminación / transferencia) ──────────────
/*
 * Cierra los servicios PENDIENTES de una vaca que ya no tienen sentido: se
 * confirmó otra preñez, parió, o perdió la cría. Quedan como CERRADO, que no
 * cuenta en las tasas de éxito (no se sabe si funcionaron o no).
 * Sin esto, cada monta registrada aparte de la preñez se quedaba "pendiente"
 * para siempre y el tablero se llenaba de avisos falsos.
 */
export async function cerrarServiciosPendientes(chapeta, { exceptoId = null, motivo = '' } = {}) {
  let n = 0;
  for (const s of await db.all('servicios')) {
    if (s.chapeta !== String(chapeta) || s.resultado !== 'PENDIENTE' || s.id === exceptoId) continue;
    s.resultado = 'CERRADO';
    s.fechaConfirmacion = hoyISO();
    s.cierre = motivo;
    await db.put('servicios', s);
    n++;
  }
  return n;
}

// Palpación negativa: la vaca está vacía, así que TODOS sus servicios
// pendientes fallaron (no solo uno).
export async function palpacionNegativa(chapeta, { fecha, causa = '' } = {}) {
  let n = 0;
  for (const s of await db.all('servicios')) {
    if (s.chapeta !== String(chapeta) || s.resultado !== 'PENDIENTE') continue;
    s.resultado = 'VACÍA';
    s.fechaConfirmacion = fecha || hoyISO();
    await db.put('servicios', s);
    n++;
  }
  await registrarEvento('VACA', chapeta, 'RESULTADO_VACÍA', { fecha: fecha || hoyISO(), causa: causa || 'Palpación: vacía' });
  return n;
}

export async function confirmarServicio(servicio, resultado, extraPrenez = {}) {
  const etiqueta = TIPO_SERVICIO[servicio.tipo] || 'servicio';
  let extra = {};
  // Si resulta preñada, creamos la preñez PRIMERO: si la vaca ya tenía una
  // preñez activa, crearPrenez lanza y no se persiste nada (el servicio queda
  // PENDIENTE, recuperable) en vez de dejar un servicio "preñada" sin preñez.
  if (resultado === 'PREÑADA') {
    const detalle = [etiqueta, servicio.raza].filter(Boolean).join(' — ');
    const fechaProbParto = await crearPrenez({
      chapeta: servicio.chapeta,
      fechaPrenez: extraPrenez.fechaPrenez || servicio.fecha,
      origen: servicio.tipo,
      dias: DIAS_GESTACION[servicio.tipo] || 280,
      observaciones: extraPrenez.observaciones || ('Por ' + detalle),
      fechaPreparto: extraPrenez.fechaPreparto || '',
      fechaProbParto: extraPrenez.fechaProbParto || '',
      servicioUid: servicio.uid || '',
    });
    extra = { fechaProbParto };
  }
  servicio.resultado = resultado;
  servicio.fechaConfirmacion = hoyISO();
  await db.put('servicios', servicio);
  await registrarEvento('VACA', servicio.chapeta, 'RESULTADO_' + resultado,
    { fecha: servicio.fecha, causa: etiqueta });
  // Las demás montas pendientes de la misma vaca ya no se van a confirmar.
  if (resultado === 'PREÑADA') {
    extra.cerrados = await cerrarServiciosPendientes(servicio.chapeta,
      { exceptoId: servicio.id, motivo: 'La preñez se atribuyó al servicio del ' + servicio.fecha });
  }
  return extra;
}

// ── Pérdida de la preñez (aborto) ─────────────────────────────────
export async function perderPrenez(chapeta, { fecha, causa = '', exceptoId = null } = {}) {
  chapeta = String(chapeta).trim();
  const activa = (await db.all('prenez')).find(p => p.chapeta === chapeta && p.estado === 'PREÑADA');
  if (!activa) throw new Error(`No hay preñez activa para la vaca ${chapeta}.`);
  const f = fecha || hoyISO();
  activa.estado = 'PERDIDA';
  activa.fechaPerdida = f;
  activa.observaciones = [activa.observaciones, 'Perdió la cría el ' + f + (causa ? ': ' + causa : '')]
    .filter(Boolean).join(' | ');
  await db.put('prenez', activa);
  await refrescarPrenezEnVaca(chapeta);
  await cerrarServiciosPendientes(chapeta, { exceptoId, motivo: 'Pérdida de la preñez' });
  await registrarEvento('VACA', chapeta, 'PÉRDIDA', { fecha: f, causa });
}

// ── Preparto ──────────────────────────────────────────────────────
export async function marcarPreparto(chapeta, fecha) {
  chapeta = String(chapeta).trim();
  const activa = (await db.all('prenez')).find(p => p.chapeta === chapeta && p.estado === 'PREÑADA');
  if (!activa) throw new Error(`No hay preñez activa para la vaca ${chapeta}.`);
  activa.fechaPreparto = fecha || hoyISO();
  await db.put('prenez', activa);
  await registrarEvento('VACA', chapeta, 'PREPARTO', { fecha: activa.fechaPreparto, causa: 'Inicio del preparto' });
}

// ── Ternera que crece y pasa a ser vaca (novilla) ─────────────────
export async function pasarANovilla(ternero, { chapeta, fecha, codigo = '', genetica = '' }) {
  chapeta = String(chapeta || '').trim();
  if (!chapeta) throw new Error('Falta la chapeta que va a llevar.');
  if ((await db.all('vacas')).some(v => v.chapeta === chapeta)) {
    throw new Error(`Ya existe un animal con la chapeta ${chapeta}.`);
  }
  const f = fecha || hoyISO();
  await db.add('vacas', {
    chapeta, codigo, genetica: genetica || ternero.genetica || '', fechaNac: ternero.fechaNac,
    sexo: 'Hembra', ultimoParto: '', criaActual: '', fechaPrenez: '', fechaProbParto: '',
    estado: 'ACTIVA', fechaSalida: '', tipo: 'vaca', nombre: ternero.nombre,
    notas: `Criada en la finca: antes ternera "${ternero.nombre}"`
      + (ternero.codigoMadre ? `, hija de la vaca ${ternero.codigoMadre}` : '') + '.',
  });
  // La foto de la ternera la acompaña en su vida de vaca.
  const nueva = (await db.all('vacas')).find(v => v.chapeta === chapeta);
  for (const [s, pre] of [['fotos', 'foto:'], ['fotosGrandes', 'fotoG:']]) {
    const f = await db.getPorUid(s, pre + ternero.uid);
    if (nueva && f && !f.deletedAt) {
      const { id, uid, updatedAt, pendienteSubir, ...resto } = f;
      await db.upsertPorUid(s, pre + nueva.uid, { ...resto, animal: nueva.uid });
    }
  }
  ternero.activo = false;
  ternero.tipoSalida = 'NOVILLA';
  ternero.fechaSalida = f;
  ternero.observaciones = [ternero.observaciones, `Pasó a vaca con la chapeta ${chapeta}`].filter(Boolean).join(' | ');
  await db.put('terneros', ternero);
  await registrarEvento('TERNERO', ternero.nombre, 'NOVILLA', { fecha: f, causa: 'Pasó a vaca con la chapeta ' + chapeta });
  await registrarEvento('VACA', chapeta, 'ALTA_VACA', { fecha: f, causa: `Novilla criada en la finca (antes ${ternero.nombre})` });
}

// Un ternero registrado a mano con madre también debe reflejarse en ella.
export async function vincularCriaConMadre(chapeta, nombre, fechaNac) {
  const vaca = (await db.all('vacas')).find(v => v.chapeta === String(chapeta));
  if (!vaca) return;
  if (!vaca.ultimoParto || (fechaNac || '') >= vaca.ultimoParto) {
    vaca.ultimoParto = fechaNac || vaca.ultimoParto;
    vaca.criaActual = nombre;
    await db.put('vacas', vaca);
  }
}

// Montas de un toro. Los servicios nuevos llevan la lista 'toros'; los viejos
// solo el texto libre en 'raza'.
export function montasDeToro(state, nombre) {
  const n = String(nombre || '').trim().toLowerCase();
  if (!n) return [];
  return state.servicios.filter(s => s.tipo === 'MN' && (Array.isArray(s.toros)
    ? s.toros.some(t => String(t).trim().toLowerCase() === n)
    : String(s.raza || '').toLowerCase().includes(n)));
}

// ── Parto ─────────────────────────────────────────────────────────
/*
 * criaEstado: 'viva' (lo normal), 'muerta' (nació muerta o murió al nacer) o
 * 'vendida' (se vendió de una). En los tres casos queda un ternero registrado,
 * porque el parto ocurrió y cuenta para la historia de la vaca.
 */
export async function registrarParto({ chapeta, fechaParto, criaNombre, sexoCria, brucelosis,
                                       complicaciones, criaEstado = 'viva', observaciones = '' }) {
  chapeta = String(chapeta).trim();
  const prenez = await db.all('prenez');
  const activa = prenez.find(p => p.chapeta === chapeta && p.estado === 'PREÑADA');
  if (!activa) throw new Error(`No hay preñez activa para la vaca ${chapeta}.`);

  const viva = criaEstado === 'viva';
  const nombre = (criaNombre || '').trim()
    || (criaEstado === 'muerta' ? `Cría ${chapeta} (murió)` : (criaEstado === 'vendida' ? `Cría ${chapeta} (vendida)` : ''));

  activa.estado = 'PARIDA';
  activa.fechaParto = fechaParto;
  activa.observaciones = ('Parto ' + fechaParto + (nombre ? ' — Cría: ' + nombre : '')
    + (criaEstado === 'muerta' ? ' (cría fallecida)' : '') + (criaEstado === 'vendida' ? ' (cría vendida)' : '')
    + (complicaciones ? ' (complicaciones)' : '')).trim();
  await db.put('prenez', activa);

  const vacas = await db.all('vacas');
  const vaca = vacas.find(v => v.chapeta === chapeta);
  if (vaca) {
    vaca.ultimoParto = fechaParto;
    vaca.criaActual = viva ? (nombre || vaca.criaActual) : (criaEstado === 'muerta' ? 'Cría fallecida' : 'Cría vendida');
    vaca.fechaPrenez = '';
    vaca.fechaProbParto = '';
    await db.put('vacas', vaca);
  }

  if (nombre) {
    await db.add('terneros', {
      nombre, sexo: sexoCria || '', fechaNac: fechaParto,
      codigoMadre: chapeta, activo: viva, fechaSalida: viva ? '' : fechaParto,
      tipoSalida: viva ? '' : (criaEstado === 'muerta' ? 'FALLECIDO' : 'VENDIDO'),
      brucelosis: brucelosis || 'No',
      observaciones: observaciones || (viva ? 'Nacido del parto de vaca ' + chapeta
        : (criaEstado === 'muerta' ? 'Nació muerta o murió al nacer' : 'Vendida al nacer')),
      ultimoPeso: null, fechaUltimoPesaje: '',
    });
    await registrarEvento('TERNERO', nombre, 'NACIMIENTO', { fecha: fechaParto, causa: 'Madre: vaca ' + chapeta });
    if (criaEstado === 'muerta') await registrarEvento('TERNERO', nombre, 'FALLECIDO', { fecha: fechaParto, causa: 'Al nacer' });
    if (criaEstado === 'vendida') await registrarEvento('TERNERO', nombre, 'VENDIDO', { fecha: fechaParto, causa: 'Vendida al nacer' });
  }
  await registrarEvento('VACA', chapeta, 'PARTO', { fecha: fechaParto,
    causa: nombre + (criaEstado === 'muerta' ? ' (cría fallecida)' : (criaEstado === 'vendida' ? ' (cría vendida)' : '')) });
  // Con el parto, cualquier servicio que quedara pendiente ya no aplica.
  await cerrarServiciosPendientes(chapeta, { motivo: 'Parto del ' + fechaParto });
}

// ── Estados de vaca / ternero ─────────────────────────────────────
export async function cambiarEstadoVaca(vaca, estado, { fecha, precio, causa } = {}) {
  vaca.estado = estado;
  if (fecha) vaca.fechaSalida = fecha;
  await db.put('vacas', vaca);
  await registrarEvento('VACA', vaca.chapeta, estado, { fecha, precio, causa });
}

export async function salidaTernero(ternero, tipo, { fecha, precio, causa } = {}) {
  ternero.activo = false;
  ternero.tipoSalida = tipo;
  if (fecha) ternero.fechaSalida = fecha;
  ternero.observaciones = (tipo === 'FALLECIDO' ? 'Fallecido' : 'Vendido')
    + (causa ? (tipo === 'FALLECIDO' ? ': ' : ' a: ') + causa : '');
  await db.put('terneros', ternero);
  await registrarEvento('TERNERO', ternero.nombre, tipo, { fecha, precio, causa });
}

// ── Pesajes ───────────────────────────────────────────────────────
export async function registrarPesaje({ fecha, nombre, peso, edadMeses, observaciones }) {
  peso = Number(peso);
  if (!nombre || !peso) throw new Error('Faltan el ternero o el peso.');
  await db.add('pesajes', {
    fecha: fecha || hoyISO(), nombre, peso,
    edadMeses: edadMeses != null && edadMeses !== '' ? Number(edadMeses) : null,
    observaciones: observaciones || '',
  });
  const terneros = await db.all('terneros');
  const t = terneros.find(x => x.nombre.trim().toLowerCase() === nombre.trim().toLowerCase());
  if (t) {
    const fechaNueva = fecha || hoyISO();
    // Solo actualiza el "último peso" si este pesaje es igual o más reciente que
    // el guardado (un pesaje retroactivo no debe pisar el peso actual real).
    if (!t.fechaUltimoPesaje || fechaNueva >= t.fechaUltimoPesaje) {
      t.ultimoPeso = peso;
      t.fechaUltimoPesaje = fechaNueva;
      await db.put('terneros', t);
    }
  }
  await registrarEvento('TERNERO', nombre, 'PESAJE', { fecha, precio: peso });
}

// ═══════ CÁLCULOS DERIVADOS (solo lectura, sobre el estado en memoria) ═══════

export function serviciosDe(state, chapeta) {
  return state.servicios.filter(s => s.chapeta === String(chapeta))
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
}
export function prenecesDe(state, chapeta) {
  return state.prenez.filter(p => p.chapeta === String(chapeta))
    .sort((a, b) => (b.fechaPrenez || '').localeCompare(a.fechaPrenez || ''));
}
export function criasDe(state, chapeta) {
  return state.terneros.filter(t => t.codigoMadre === String(chapeta));
}
export function pesajesDe(state, nombre) {
  return state.pesajes.filter(p => p.nombre.trim().toLowerCase() === String(nombre).trim().toLowerCase())
    .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
}
export function eventosDe(state, refId) {
  return state.eventos.filter(e => e.refId === String(refId))
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
}

// Ganancia diaria de peso (kg/día) entre primer y último pesaje
export function gdpDe(state, nombre) {
  const ps = pesajesDe(state, nombre);
  if (ps.length < 2) return null;
  const dias = diasEntre(ps[0].fecha, ps[ps.length - 1].fecha);
  if (!dias || dias <= 0) return null;
  return (ps[ps.length - 1].peso - ps[0].peso) / dias;
}

export const esToro = a => a.tipo === 'toro';
export const soloVacas = arr => arr.filter(x => !esToro(x));

// ── Estado reproductivo de una vaca ───────────────────────────────
// Días de espera tras el parto antes de considerar que una vaca está atrasada.
// En trópico / doble propósito se usa un margen más amplio que en lechería.
export const ESPERA_POSPARTO = AJUSTES_DEFECTO.esperaPosparto; // (valor de partida; manda ajustes(state))
export const DIAS_PALPAR = AJUSTES_DEFECTO.diasPalpar;         // antes de esto un servicio aún no se puede confirmar

/*
 * Devuelve cómo va cada vaca en su ciclo reproductivo:
 *   PREÑADA   → tiene preñez activa
 *   ESPERANDO → le hicieron un servicio y falta confirmar
 *   DESCANSO  → parió hace poco (menos de ESPERA_POSPARTO días)
 *   SIN_SERVICIO → ya pasó el descanso y no tiene ningún servicio: hay que actuar
 *   NOVILLA   → nunca ha parido (no aplica el conteo de días vacía)
 */
export function estadoReproductivo(state, vaca) {
  if (esToro(vaca) || vaca.estado !== 'ACTIVA') return { estado: 'NO_APLICA' };

  const hoy = hoyISO();
  if (state.prenez.some(p => p.chapeta === vaca.chapeta && p.estado === 'PREÑADA')) {
    return { estado: 'PREÑADA' };
  }

  // En ciclo: la están sincronizando para inseminar o transferir.
  const ciclo = cicloDe(state, vaca.chapeta);
  if (ciclo) return { estado: 'EN_CICLO', lote: ciclo.lote, paso: pasoSiguiente(ciclo.lote) };

  // Servicios hechos después del último parto (o todos, si nunca ha parido)
  const servicios = state.servicios.filter(s => s.chapeta === vaca.chapeta
    && (!vaca.ultimoParto || (s.fecha || '') > vaca.ultimoParto));
  const pendiente = servicios.filter(s => s.resultado === 'PENDIENTE')
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))[0];

  const diasVacia = vaca.ultimoParto ? diasEntre(vaca.ultimoParto, hoy) : null;
  const aj = ajustes(state);

  if (pendiente) {
    const d = diasEntre(pendiente.fecha, hoy);
    return { estado: 'ESPERANDO', diasVacia, servicios: servicios.length,
      diasServicio: d, listoParaPalpar: d != null && d >= aj.diasPalpar };
  }

  if (!vaca.ultimoParto) return { estado: 'NOVILLA', servicios: servicios.length };

  if (diasVacia != null && diasVacia <= aj.esperaPosparto) {
    return { estado: 'DESCANSO', diasVacia, servicios: servicios.length };
  }

  return { estado: 'SIN_SERVICIO', diasVacia, servicios: servicios.length };
}

// Vacas sin servicio (ya pasó el descanso posparto y no hay nada en marcha),
// ordenadas de la más atrasada a la menos.
export function vacasSinServicio(state) {
  return state.vacas
    .filter(v => !esToro(v) && v.estado === 'ACTIVA')
    .map(v => ({ vaca: v, ...estadoReproductivo(state, v) }))
    .filter(x => x.estado === 'SIN_SERVICIO')
    .sort((a, b) => (b.diasVacia || 0) - (a.diasVacia || 0));
}

// Semáforo por días vacía: verde ≤100, amarillo 101-150, rojo >150
export function semaforoDiasVacia(dias) {
  if (dias == null) return '';
  if (dias > 150) return 'rojo';
  if (dias > 100) return 'amarillo';
  return 'verde';
}

export function kpisHato(state) {
  const v = state.vacas.filter(x => !esToro(x)), t = state.terneros;
  return {
    toros: state.vacas.filter(x => esToro(x) && x.estado === 'ACTIVA').length,
    sinServicio: vacasSinServicio(state).length,
    vacasActivas: v.filter(x => x.estado === 'ACTIVA').length,
    vacasVendidas: v.filter(x => x.estado === 'VENDIDA').length,
    vacasFallecidas: v.filter(x => x.estado === 'FALLECIDA').length,
    prenadas: state.prenez.filter(p => p.estado === 'PREÑADA').length,
    ternerosVivos: t.filter(x => x.activo).length,
    ternerosVendidos: t.filter(x => x.tipoSalida === 'VENDIDO').length,
    ternerosFallecidos: t.filter(x => x.tipoSalida === 'FALLECIDO').length,
    totalAnimales: v.filter(x => x.estado === 'ACTIVA').length + t.filter(x => x.activo).length,
  };
}

// Nacimientos de terneros por mes (para la gráfica del tablero)
export function nacimientosPorMes(state, nMeses = 12) {
  const meses = ultimosMeses(nMeses);
  const mapa = Object.fromEntries(meses.map(m => [m, 0]));
  for (const t of state.terneros) {
    const k = mesKey(t.fechaNac);
    if (k in mapa) mapa[k]++;
  }
  return meses.map(m => ({ key: m, value: mapa[m] }));
}

// Composición del hato activo por genética
export function geneticasHato(state) {
  const mapa = {};
  for (const v of state.vacas.filter(x => x.estado === 'ACTIVA' && !esToro(x))) {
    const g = v.genetica || 'Sin registro';
    mapa[g] = (mapa[g] || 0) + 1;
  }
  return Object.entries(mapa)
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value }));
}

export function kpisReproduccion(state) {
  // Solo cuentan los servicios con resultado conocido; los CERRADO no se sabe.
  const conf = state.servicios.filter(s => s.resultado === 'PREÑADA' || s.resultado === 'VACÍA');
  const tasa = arr => {
    const c = arr.filter(s => s.resultado === 'PREÑADA').length;
    return arr.length ? { pct: Math.round((c / arr.length) * 100), n: arr.length } : null;
  };
  return {
    prenadas: state.prenez.filter(p => p.estado === 'PREÑADA').length,
    pendientes: state.servicios.filter(s => s.resultado === 'PENDIENTE').length,
    tasaMN: tasa(conf.filter(s => s.tipo === 'MN')),
    tasaIA: tasa(conf.filter(s => s.tipo === 'IA')),
    tasaTE: tasa(conf.filter(s => s.tipo === 'TE')),
  };
}

// ── Alertas para el tablero ───────────────────────────────────────
export function alertas(state) {
  const hoy = hoyISO();
  const aj = ajustes(state);
  const out = { partosProximos: [], partosVencidos: [], serviciosPorConfirmar: [],
                reaplicaciones: [], preparto: [], ciclo: [] };

  // Vacas en ciclo: avisa la víspera, el día y si se pasó.
  for (const { lote, vacas } of lotesActivos(state)) {
    const paso = pasoSiguiente(lote);
    if (!paso) continue;
    const dias = diasEntre(hoy, paso.fecha);
    if (dias != null && dias <= 1) out.ciclo.push({ lote, vacas, paso, dias });
  }
  out.ciclo.sort((a, b) => a.dias - b.dias);

  for (const t of (state.tratamientos || [])) {
    if (t.estado !== 'PENDIENTE' || !t.fechaReaplicar) continue;
    const dias = diasEntre(hoy, t.fechaReaplicar);
    if (dias != null && dias <= 15) out.reaplicaciones.push({ ...t, dias });
  }
  out.reaplicaciones.sort((a, b) => a.dias - b.dias);

  for (const p of state.prenez) {
    if (p.estado !== 'PREÑADA' || !p.fechaProbParto) continue;
    const dias = diasEntre(hoy, p.fechaProbParto);
    if (dias == null) continue;
    if (dias < 0) out.partosVencidos.push({ ...p, dias });
    else if (dias <= aj.diasAvisoParto) out.partosProximos.push({ ...p, dias });
  }
  out.partosProximos.sort((a, b) => a.dias - b.dias);
  out.partosVencidos.sort((a, b) => a.dias - b.dias);

  // Vacas que ya deberían estar en preparto y a las que no se les ha anotado.
  for (const p of state.prenez) {
    if (p.estado !== 'PREÑADA' || !p.fechaProbParto || p.fechaPreparto) continue;
    const dias = diasEntre(hoy, p.fechaProbParto);
    if (dias != null && dias >= 0 && dias <= aj.diasPreparto) out.preparto.push({ ...p, dias });
  }
  out.preparto.sort((a, b) => a.dias - b.dias);

  // Servicios por confirmar: uno por vaca (el más reciente), y solo si de
  // verdad hay algo que confirmar: la vaca sigue activa, no está ya preñada y
  // el servicio es posterior a su último parto.
  const prenadas = new Set(state.prenez.filter(p => p.estado === 'PREÑADA').map(p => p.chapeta));
  const porVaca = new Map();
  for (const s of state.servicios) {
    if (s.resultado !== 'PENDIENTE' || !s.fecha) continue;
    const v = state.vacas.find(x => x.chapeta === s.chapeta);
    if (!v || v.estado !== 'ACTIVA' || prenadas.has(s.chapeta)) continue;
    if (v.ultimoParto && s.fecha <= v.ultimoParto) continue;
    const dias = diasEntre(s.fecha, hoy);
    if (dias == null || dias < aj.diasPalpar) continue;
    const previo = porVaca.get(s.chapeta);
    if (!previo || s.fecha > previo.fecha) porVaca.set(s.chapeta, { ...s, dias });
  }
  out.serviciosPorConfirmar = [...porVaca.values()].sort((a, b) => b.dias - a.dias);

  return out;
}

// ── Sanidad ───────────────────────────────────────────────────────
// ── Catálogo de vacunas y productos ───────────────────────────────
export const TIPOS_PRODUCTO = {
  VACUNA: '💉 Vacuna',
  TRATAMIENTO: '💊 Tratamiento',
  DESPARASITANTE: '🪱 Desparasitante',
  VITAMINA: '🧪 Vitamina o suplemento',
};

export function animalPorUid(state, uid) {
  return state.vacas.find(v => v.uid === uid) || state.terneros.find(t => t.uid === uid) || null;
}

// Las aplicaciones viejas no guardaban la lista de animales sino un texto
// ("Toda la lechería"): se entiende como todas las vacas activas.
const esGrupoLecheria = t => /lecher|tod[oa]s?\b/i.test(t.aplicadoA || '');

export function animalesDeTratamiento(state, t) {
  if (Array.isArray(t.animales)) return t.animales.map(u => animalPorUid(state, u)).filter(Boolean);
  if (esGrupoLecheria(t)) return state.vacas.filter(v => v.estado === 'ACTIVA' && !esToro(v));
  const una = state.vacas.find(v => v.chapeta === String(t.aplicadoA || '').trim());
  return una ? [una] : [];
}

// Las vacunas y tratamientos que recibió un animal (para su hoja de vida).
export function tratamientosDe(state, animal) {
  return (state.tratamientos || []).filter(t => {
    if (Array.isArray(t.animales)) return t.animales.includes(animal.uid);
    if (animal.chapeta == null || esToro(animal)) return false;
    return esGrupoLecheria(t) || String(t.aplicadoA || '').trim() === animal.chapeta;
  }).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
}

// "Toda la lechería (58 vacas)" · "Vaca 043, Pecosa" · "12 vacas, 3 terneros"
export function resumenAnimales(state, lista) {
  const nombre = a => a.chapeta != null ? (esToro(a) ? 'Toro ' : 'Vaca ') + a.chapeta : a.nombre;
  if (lista.length <= 3) return lista.map(nombre).join(', ');
  const vacasActivas = state.vacas.filter(v => v.estado === 'ACTIVA' && !esToro(v)).length;
  const vacas = lista.filter(a => a.chapeta != null && !esToro(a)).length;
  const toros = lista.filter(a => a.chapeta != null && esToro(a)).length;
  const terneros = lista.filter(a => a.chapeta == null).length;
  const s = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const partes = [];
  if (vacas) partes.push(vacas === vacasActivas ? `toda la lechería (${vacas} vacas)` : s(vacas, 'vaca', 'vacas'));
  if (toros) partes.push(s(toros, 'toro', 'toros'));
  if (terneros) partes.push(s(terneros, 'ternero', 'terneros'));
  const txt = partes.join(', ');
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

// Productos guardados + los que aparecen en aplicaciones viejas, con su uso.
export function catalogo(state) {
  const mapa = new Map();
  for (const p of (state.productos || [])) mapa.set(sinTildes(p.nombre), { ...p });
  for (const t of (state.tratamientos || [])) {
    const k = sinTildes(t.producto);
    if (!k) continue;
    if (!mapa.has(k)) mapa.set(k, { nombre: t.producto, tipo: '', diasReaplicar: Number(t.diasReaplicar) || 0, virtual: true });
    const p = mapa.get(k);
    if (!p.ultima || (t.fecha || '') > p.ultima.fecha) p.ultima = { fecha: t.fecha, n: animalesDeTratamiento(state, t).length };
  }
  return [...mapa.values()].sort((a, b) =>
    (b.ultima ? b.ultima.fecha : '').localeCompare(a.ultima ? a.ultima.fecha : '') || a.nombre.localeCompare(b.nombre, 'es'));
}

export async function guardarProducto(state, { nombre, tipo = 'VACUNA', diasReaplicar, notas = '' }, existente = null) {
  nombre = String(nombre || '').trim();
  if (!nombre) throw new Error('Falta el nombre.');
  const otro = (state.productos || []).find(p => (!existente || p.id !== existente.id) && mismoNombre(p.nombre, nombre));
  if (otro) throw new Error(`Ya existe "${otro.nombre}".`);
  const datos = { nombre, tipo, diasReaplicar: Number(diasReaplicar) || 0, notas: notas || '' };
  if (!existente) return db.add('productos', datos);
  const antes = existente.nombre;
  Object.assign(existente, datos);
  await db.put('productos', existente);
  // Si se le cambió el nombre, sus aplicaciones lo siguen.
  if (antes !== nombre) {
    for (const t of await db.all('tratamientos')) {
      if (mismoNombre(t.producto, antes)) { t.producto = nombre; await db.put('tratamientos', t); }
    }
  }
}

export function eliminarProducto(p) { return db.del('productos', p.id); }

// ── Aplicaciones (cada vez que se aplica algo, y a quiénes) ──────
export async function registrarTratamiento({ fecha, producto, animales = null, aplicadoA, diasReaplicar, notas }) {
  fecha = fecha || hoyISO();
  const dias = Number(diasReaplicar) || 0;
  await db.add('tratamientos', {
    fecha, producto, aplicadoA: aplicadoA || 'Toda la lechería',
    ...(Array.isArray(animales) ? { animales } : {}),
    diasReaplicar: dias, fechaReaplicar: dias ? addDias(fecha, dias) : '',
    estado: 'PENDIENTE', notas: notas || '',
  });
  await registrarEvento('SANIDAD', aplicadoA || 'Toda la lechería', 'TRATAMIENTO',
    { fecha, causa: producto + (dias ? ` — refuerzo en ${dias} días` : '') });
}

export async function actualizarTratamiento(t, { fecha, producto, animales, aplicadoA, diasReaplicar, notas }) {
  const dias = Number(diasReaplicar) || 0;
  Object.assign(t, {
    fecha, producto, animales, aplicadoA, notas: notas || '',
    diasReaplicar: dias, fechaReaplicar: dias ? addDias(fecha, dias) : '',
  });
  await db.put('tratamientos', t);
}

export function eliminarTratamiento(t) { return db.del('tratamientos', t.id); }

// Marca un tratamiento como reaplicado: lo cierra y crea el siguiente ciclo.
export async function reaplicarTratamiento(trat, fecha) {
  fecha = fecha || hoyISO();
  trat.estado = 'HECHO';
  await db.put('tratamientos', trat);
  await registrarTratamiento({
    fecha, producto: trat.producto, aplicadoA: trat.aplicadoA,
    ...(Array.isArray(trat.animales) ? { animales: [...trat.animales] } : {}),
    diasReaplicar: trat.diasReaplicar, notas: trat.notas,
  });
}

// ═══════ CRÍAS REPETIDAS Y NOMBRES ═══════
// Una vaca no vuelve a parir antes de ~9 meses: dos crías de la misma madre
// con menos de esto entre una y otra son gemelos o un registro repetido.
export const DIAS_ENTRE_PARTOS = 240;

const sinTildes = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
// "Hércules" y "Hercules" son el mismo nombre (así se coló un ternero repetido).
export const mismoNombre = (a, b) => sinTildes(a) === sinTildes(b);

// El parto más cercano a 'fecha' que ya tenga registrado la vaca (por sus
// crías o por su "último parto"), si está a menos de DIAS_ENTRE_PARTOS.
export function partoReciente(state, chapeta, fecha) {
  const f = fecha || hoyISO();
  const crias = state.terneros
    .filter(t => t.codigoMadre === String(chapeta) && t.fechaNac)
    .map(t => ({ cria: t, fecha: t.fechaNac, dias: diasEntre(t.fechaNac, f) }))
    .filter(x => x.dias != null && Math.abs(x.dias) < DIAS_ENTRE_PARTOS)
    .map(x => ({ ...x, dias: Math.abs(x.dias) }))
    .sort((a, b) => a.dias - b.dias);
  if (crias.length) return crias[0];
  const v = vacaDe(state, chapeta);
  const d = v && v.ultimoParto ? diasEntre(v.ultimoParto, f) : null;
  if (d != null && Math.abs(d) < DIAS_ENTRE_PARTOS) return { cria: null, fecha: v.ultimoParto, dias: Math.abs(d) };
  return null;
}

// Nombre que se puede usar para un ternero. Los nombres genéricos de los que
// se van a vender ("NN", "Ternero NN") se repiten mucho: a esos se les agrega
// la madre para que no choquen. Cualquier otro nombre repetido es un error.
const ES_NN = /^(terner[oa]\s+|cr[ií]a\s+)?n\.?\s?n\.?$/i;
export function nombreDisponible(state, nombre, { madre = '', excepto = null, automatico = false } = {}) {
  const limpio = String(nombre || '').trim();
  const ocupado = n => state.terneros.find(t => t !== excepto && t.id !== (excepto && excepto.id) && mismoNombre(t.nombre, n));
  const choque = ocupado(limpio);
  if (!choque) return limpio;
  if (automatico || ES_NN.test(limpio)) {
    const base = madre && !limpio.includes(`(${madre})`) ? `${limpio} (${madre})` : limpio;
    let cand = base, n = 2;
    while (ocupado(cand)) cand = `${base} ${n++}`;
    return cand;
  }
  throw new Error(`Ya existe un ternero llamado "${choque.nombre}". Ponle otro nombre.`);
}

// Una vaca parió pero no figura preñada: ¿había una preñez que se marcó como
// perdida o que se borró, con el parto probable cerca de esta fecha?
export async function prenezCandidata(chapeta, fechaParto) {
  const lista = (await db.allRaw('prenez'))
    .filter(p => p.chapeta === String(chapeta) && (p.deletedAt || p.estado === 'PERDIDA') && p.fechaProbParto)
    .map(p => ({ p, d: Math.abs(diasEntre(p.fechaProbParto, fechaParto) ?? 9999) }))
    .filter(x => x.d <= 100)
    .sort((a, b) => a.d - b.d);
  return lista.length ? lista[0].p : null;
}

// "Sí parió de esa preñez": se recupera la preñez borrada o "perdida".
export async function reactivarPrenez(p) {
  await sinOtraActiva(p.chapeta, p.id);
  await db.revivir('prenez', p.id, {
    estado: 'PREÑADA', fechaPerdida: '',
    observaciones: [p.observaciones, 'Recuperada: no se había perdido, parió'].filter(Boolean).join(' | '),
  });
  await refrescarPrenezEnVaca(p.chapeta);
  await registrarEvento('VACA', p.chapeta, 'CORRECCIÓN',
    { fecha: p.fechaPrenez, causa: `Se recuperó la preñez del ${p.fechaPrenez}: sí parió` });
}

// Ternero que llega de afuera (comprado o traído): no tiene madre en la finca.
export async function registrarTerneroComprado({ nombre, sexo, fechaNac, fechaIngreso, procedencia, precio, genetica, brucelosis, observaciones }) {
  const f = fechaIngreso || hoyISO();
  await db.add('terneros', {
    nombre, sexo: sexo || '', fechaNac: fechaNac || '', codigoMadre: '', activo: true,
    fechaSalida: '', tipoSalida: '', brucelosis: brucelosis || 'No', observaciones: observaciones || '',
    ultimoPeso: null, fechaUltimoPesaje: '', genetica: genetica || '',
    origen: 'COMPRADO', fechaIngreso: f, procedencia: procedencia || '',
    precioCompra: precio !== '' && precio != null ? Number(precio) : null,
  });
  await registrarEvento('TERNERO', nombre, 'INGRESO',
    { fecha: f, precio, causa: procedencia ? 'Llegó de ' + procedencia : 'Llegó de afuera' });
}

// "Es el mismo ternero": la preñez se cierra con la cría que ya existe, sin
// crear otra.
export async function cerrarPrenezConCria(chapeta, cria) {
  chapeta = String(chapeta);
  const activa = (await db.all('prenez')).find(p => p.chapeta === chapeta && p.estado === 'PREÑADA');
  if (activa) {
    activa.estado = 'PARIDA';
    activa.fechaParto = cria.fechaNac;
    activa.observaciones = 'Parto ' + cria.fechaNac + ' — Cría: ' + cria.nombre;
    await db.put('prenez', activa);
  }
  const vaca = (await db.all('vacas')).find(v => v.chapeta === chapeta);
  if (vaca) {
    if (!vaca.ultimoParto || cria.fechaNac >= vaca.ultimoParto) {
      vaca.ultimoParto = cria.fechaNac;
      vaca.criaActual = cria.nombre;
    }
    vaca.fechaPrenez = '';
    vaca.fechaProbParto = '';
    await db.put('vacas', vaca);
  }
  await cerrarServiciosPendientes(chapeta, { motivo: 'Parto del ' + cria.fechaNac });
  await registrarEvento('VACA', chapeta, 'CORRECCIÓN',
    { fecha: cria.fechaNac, causa: `Preñez cerrada con la cría que ya estaba registrada: ${cria.nombre}` });
}

// Cambiar el nombre de un ternero (por ejemplo a "NN" porque se va a vender).
// Sus pesajes, su bitácora y lo que dice su madre van con el nombre, así que
// se actualizan todos.
export async function renombrarTernero(state, ternero, nuevo) {
  const viejo = ternero.nombre;
  const nombre = nombreDisponible(state, nuevo, { madre: ternero.codigoMadre, excepto: ternero });
  if (!nombre) throw new Error('Falta el nombre.');
  if (nombre === viejo) return viejo;
  const clave = viejo.trim().toLowerCase();
  for (const p of await db.all('pesajes')) {
    if (String(p.nombre || '').trim().toLowerCase() === clave) { p.nombre = nombre; await db.put('pesajes', p); }
  }
  for (const e of await db.all('eventos')) {
    if (e.categoria === 'TERNERO' && e.refId === viejo) { e.refId = nombre; await db.put('eventos', e); }
    else if (e.categoria === 'VACA' && e.tipo === 'PARTO' && e.refId === ternero.codigoMadre && e.causa === viejo) {
      e.causa = nombre; await db.put('eventos', e);
    }
  }
  if (ternero.codigoMadre) {
    const madre = (await db.all('vacas')).find(v => v.chapeta === ternero.codigoMadre);
    if (madre && madre.criaActual === viejo) { madre.criaActual = nombre; await db.put('vacas', madre); }
    for (const p of await db.all('prenez')) {
      if (p.chapeta === ternero.codigoMadre && (p.observaciones || '').includes('Cría: ' + viejo)) {
        p.observaciones = p.observaciones.replace('Cría: ' + viejo, 'Cría: ' + nombre);
        await db.put('prenez', p);
      }
    }
  }
  ternero.nombre = nombre;
  await db.put('terneros', ternero);
  await registrarEvento('TERNERO', nombre, 'CORRECCIÓN', { fecha: hoyISO(), causa: `Antes se llamaba ${viejo}` });
  return nombre;
}

/*
 * Eliminar un ternero registrado por error (repetido o mal hecho). No es lo
 * mismo que venderlo o que se muera: eso queda en su historia; esto lo quita.
 * Se van con él sus pesajes, su foto y su bitácora, y la madre deja de
 * nombrarlo como su cría.
 */
export async function eliminarTernero(ternero) {
  const nombre = ternero.nombre;
  const clave = nombre.trim().toLowerCase();
  const terneros = await db.all('terneros');
  // Si (por error) hay otro con el mismo nombre, no se tocan pesajes ni bitácora
  // por nombre: serían también del otro.
  const homonimo = terneros.some(x => x.id !== ternero.id && x.nombre.trim().toLowerCase() === clave);
  await db.del('terneros', ternero.id);
  let pesajes = 0;
  if (!homonimo) {
    for (const p of await db.all('pesajes')) {
      if (String(p.nombre || '').trim().toLowerCase() === clave) { await db.del('pesajes', p.id); pesajes++; }
    }
    for (const e of await db.all('eventos')) {
      if (e.categoria === 'TERNERO' && e.refId === nombre) await db.del('eventos', e.id);
    }
  }
  await db.borrarPorUid('fotos', 'foto:' + ternero.uid);
  await db.borrarPorUid('fotosGrandes', 'fotoG:' + ternero.uid);

  const madre = ternero.codigoMadre && (await db.all('vacas')).find(v => v.chapeta === ternero.codigoMadre);
  if (madre) {
    const cerca = x => { const d = diasEntre(x.fechaNac, ternero.fechaNac); return d != null && Math.abs(d) <= 3; };
    const gemelo = terneros.find(x => x.id !== ternero.id && x.codigoMadre === madre.chapeta && cerca(x));
    // Si el parto quedó anotado dos veces (una con cada cría), se quita el que
    // nombra a la cría eliminada; el parto de verdad queda con la otra.
    const partos = (await db.all('eventos')).filter(e => e.refId === madre.chapeta && e.tipo === 'PARTO' && cerca({ fechaNac: e.fecha }));
    if (partos.length > 1) {
      for (const e of partos) if (String(e.causa || '').startsWith(nombre)) await db.del('eventos', e.id);
    }
    if (madre.criaActual === nombre) {
      madre.criaActual = gemelo ? gemelo.nombre : '';
      await db.put('vacas', madre);
    }
    for (const p of await db.all('prenez')) {
      if (p.chapeta === madre.chapeta && (p.observaciones || '').includes('Cría: ' + nombre)) {
        p.observaciones = p.observaciones.replace('Cría: ' + nombre, gemelo ? 'Cría: ' + gemelo.nombre : 'Cría eliminada');
        await db.put('prenez', p);
      }
    }
    await registrarEvento('VACA', madre.chapeta, 'CORRECCIÓN',
      { fecha: hoyISO(), causa: `Se eliminó el ternero ${nombre} (registro repetido o mal hecho)` });
  }
  return { pesajes };
}

// ═══════ PREÑEZ: CUANDO EL MÉTODO NO CUADRA ═══════
// "La preñez es de este servicio, la otra se registró mal": se corrige la
// preñez que ya existe (no se crea otra) con el método, la fecha y el parto
// probable de este servicio.
export async function reatribuirPrenez(prenez, servicio) {
  const metodo = TIPO_SERVICIO[servicio.tipo] || 'servicio';
  const antes = `${(ORIGEN_PRENEZ[origenDe(prenez)] || 'método sin definir').toLowerCase()} del ${prenez.fechaPrenez}`;
  const motivo = `La preñez se atribuyó a la ${metodo} del ${servicio.fecha}`;
  if (prenez.servicioUid && prenez.servicioUid !== servicio.uid) {
    const previo = (await db.all('servicios')).find(x => x.uid === prenez.servicioUid);
    if (previo && previo.resultado === 'PREÑADA') {
      previo.resultado = 'CERRADO';
      previo.cierre = motivo;
      await db.put('servicios', previo);
    }
  }
  prenez.origen = servicio.tipo;
  prenez.fechaPrenez = servicio.fecha;
  prenez.fechaProbParto = addDias(servicio.fecha, DIAS_GESTACION[servicio.tipo] || 280);
  prenez.servicioUid = servicio.uid || '';
  prenez.observaciones = [prenez.observaciones, `Corregido: antes figuraba ${antes}`].filter(Boolean).join(' | ');
  await db.put('prenez', prenez);
  servicio.resultado = 'PREÑADA';
  servicio.fechaConfirmacion = hoyISO();
  await db.put('servicios', servicio);
  await refrescarPrenezEnVaca(prenez.chapeta);
  await cerrarServiciosPendientes(prenez.chapeta, { exceptoId: servicio.id, motivo });
  await registrarEvento('VACA', prenez.chapeta, 'CORRECCIÓN',
    { fecha: servicio.fecha, causa: `${motivo} (antes: ${antes})` });
  return prenez.fechaProbParto;
}

// "No estaba preñada: esa preñez se registró mal". Se quita la preñez, y el
// servicio del que venía (si se sabe) queda como no exitoso.
export async function prenezMalRegistrada(prenez) {
  if (prenez.servicioUid) {
    const s = (await db.all('servicios')).find(x => x.uid === prenez.servicioUid);
    if (s && s.resultado === 'PREÑADA') {
      s.resultado = 'VACÍA';
      s.fechaConfirmacion = hoyISO();
      await db.put('servicios', s);
    }
  }
  await eliminarPrenez(prenez);
}

const fechaCorta = iso => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—');

async function sinOtraActiva(chapeta, exceptoId) {
  const otra = (await db.all('prenez')).find(p => p.chapeta === String(chapeta) && p.estado === 'PREÑADA' && p.id !== exceptoId);
  if (otra) {
    throw new Error(`La vaca ${chapeta} ya tiene otra preñez activa (desde el ${fechaCorta(otra.fechaPrenez)}).`
      + ' Corrige o elimina esa primero.');
  }
}

// ═══════ REPETIDOS ENTRE APARATOS ═══════
/*
 * Dos aparatos pueden registrar lo mismo casi a la vez: cada uno revisa con
 * sus propios datos y aún no sabe del otro (la 056 el 21-oct: la misma
 * preñez desde la tablet y el celular con 45 s de diferencia). Lo que quedó
 * IDÉNTICO se deja una sola vez. Se conserva el de uid menor: es una regla
 * fija, así todos los aparatos borran el mismo y nunca los dos.
 * Devuelve cuántos registros repetidos se quitaron.
 */
export async function depurarRepetidos() {
  let n = 0;
  n += await quitarRepetidos('prenez', (await db.all('prenez')).filter(p => p.estado === 'PREÑADA'),
    p => [p.chapeta, p.fechaPrenez, p.origen || ''].join('|'));
  n += await quitarRepetidos('terneros', await db.all('terneros'),
    t => [sinTildes(t.nombre), t.codigoMadre || '', t.fechaNac || ''].join('|'));
  n += await quitarRepetidos('servicios', await db.all('servicios'),
    s => [s.chapeta, s.fecha, s.tipo, sinTildes(s.raza), sinTildes(s.material), s.resultado].join('|'));
  const TIPOS = ['PREÑEZ', 'PARTO', 'NACIMIENTO', 'MONTA', 'INSEMINACIÓN', 'TRANSFERENCIA', 'ALTA_TERNERO'];
  n += await quitarRepetidos('eventos', (await db.all('eventos')).filter(e => TIPOS.includes(e.tipo)),
    e => [e.categoria, e.refId, e.tipo, e.fecha, e.causa || ''].join('|'));
  return n;
}

async function quitarRepetidos(store, filas, clave) {
  const grupos = new Map();
  for (const r of filas) {
    const k = clave(r);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(r);
  }
  let n = 0;
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => String(a.uid).localeCompare(String(b.uid)));
    for (const r of g.slice(1)) { await db.del(store, r.id); n++; }
  }
  return n;
}

// Vacas con más de una preñez activa que NO son idénticas: no se puede
// adivinar cuál es la buena; se avisa para que alguien lo resuelva.
export function preñecesCruzadas(state) {
  const porVaca = new Map();
  for (const p of state.prenez) {
    if (p.estado !== 'PREÑADA') continue;
    if (!porVaca.has(p.chapeta)) porVaca.set(p.chapeta, []);
    porVaca.get(p.chapeta).push(p);
  }
  return [...porVaca.entries()].filter(([, l]) => l.length > 1).map(([chapeta, lista]) => ({ chapeta, lista }));
}

// La vaca puede estar en el estado dado según los datos actuales
export function vacaDe(state, chapeta) {
  return state.vacas.find(v => v.chapeta === String(chapeta));
}
export function terneroDe(state, nombre) {
  return state.terneros.find(t => t.nombre.trim().toLowerCase() === String(nombre).trim().toLowerCase());
}

// ── Sincronización: poner vacas "en ciclo" para inseminar o transferir ──
/*
 * Un LOTE es un grupo de vacas a las que les empezaron el mismo protocolo el
 * mismo día. La app precarga los DÍAS de cada protocolo (qué toca el día 0, el
 * 8, el 10…); los productos y las dosis los decide el veterinario y se anotan
 * en las notas. Calendarios tomados de Cutaia/Bó (IRAC-Syntex), Irouléguy
 * (TETF) y tesis colombianas en cebú; el día 0 es el día del dispositivo.
 *
 * Cada paso: [día, tipo, qué se hace, nota]. Tipos: 'inicio', 'retiro',
 * 'inyeccion', 'calor' (solo informa, no se marca) y 'servicio' (el último).
 * ventana: horas después del retiro entre las que se insemina.
 */
export const PROTOCOLOS = {
  conv8: { para: 'IA', nombre: 'El más usado: retiro día 8, inseminar día 10', ventana: [48, 56], pasos: [
    [0, 'inicio', 'Poner el dispositivo'],
    [8, 'retiro', 'Retirar el dispositivo e inyectar'],
    [10, 'servicio', 'Inseminar', 'entre 48 y 56 horas después del retiro'] ] },
  conv9: { para: 'IA', nombre: 'Con benzoato el día 9, inseminar día 10', ventana: [52, 56], pasos: [
    [0, 'inicio', 'Poner el dispositivo'],
    [8, 'retiro', 'Retirar el dispositivo e inyectar'],
    [9, 'inyeccion', 'Inyectar el benzoato', '24 horas después del retiro'],
    [10, 'servicio', 'Inseminar', 'entre 52 y 56 horas después del retiro'] ] },
  jsynch: { para: 'IA', nombre: 'J-Synch: retiro día 6, inseminar día 9', ventana: [72, 72], pasos: [
    [0, 'inicio', 'Poner el dispositivo'],
    [6, 'retiro', 'Retirar el dispositivo e inyectar'],
    [9, 'servicio', 'Inyectar e inseminar', 'a las 72 horas del retiro'] ] },
  cosynch5: { para: 'IA', nombre: 'De 5 días: retiro día 5, inseminar día 8', ventana: [72, 72], pasos: [
    [0, 'inicio', 'Poner el dispositivo e inyectar'],
    [5, 'retiro', 'Retirar el dispositivo e inyectar'],
    [8, 'servicio', 'Inyectar e inseminar', 'a las 72 horas del retiro'] ] },
  ovsynch: { para: 'IA', nombre: 'Solo inyecciones: inseminar día 10', pasos: [
    [0, 'inicio', 'Primera inyección'],
    [7, 'inyeccion', 'Segunda inyección'],
    [9, 'inyeccion', 'Tercera inyección'],
    [10, 'servicio', 'Inseminar', 'de 16 a 20 horas después de la tercera inyección'] ] },
  te17: { para: 'TE', nombre: 'El más usado: retiro día 8, transferir día 17', pasos: [
    [0, 'inicio', 'Poner el dispositivo'],
    [8, 'retiro', 'Retirar el dispositivo e inyectar'],
    [10, 'calor', 'Calor esperado', 'no hace falta verlo'],
    [17, 'servicio', 'Revisar el cuerpo lúteo y transferir', 'solo a las que tengan cuerpo lúteo'] ] },
  te16: { para: 'TE', nombre: 'Retiro día 7, transferir día 16', pasos: [
    [0, 'inicio', 'Poner el dispositivo'],
    [7, 'retiro', 'Retirar el dispositivo e inyectar'],
    [9, 'calor', 'Calor esperado', 'no hace falta verlo'],
    [16, 'servicio', 'Revisar el cuerpo lúteo y transferir', 'solo a las que tengan cuerpo lúteo'] ] },
  otroIA: { para: 'IA', nombre: 'Otro: yo pongo el día de la inseminación', libre: true, pasos: [
    [0, 'inicio', 'Empezó el protocolo'],
    [10, 'servicio', 'Inseminar'] ] },
  otroTE: { para: 'TE', nombre: 'Otro: yo pongo el día de la transferencia', libre: true, pasos: [
    [0, 'inicio', 'Empezó el protocolo'],
    [17, 'servicio', 'Revisar el cuerpo lúteo y transferir'] ] },
};
export const protocolosPara = para => Object.entries(PROTOCOLOS).filter(([, p]) => p.para === para)
  .map(([clave, p]) => ({ clave, ...p }));

// Los pasos con su fecha. El día 0 queda hecho si ya pasó: registrar el lote
// ES decir que se les puso el dispositivo.
export function pasosProtocolo(clave, fechaInicio, fechaServicio = '') {
  const p = PROTOCOLOS[clave];
  if (!p) return [];
  return p.pasos.map(([dia, tipo, que, nota = '']) => {
    let fecha = addDias(fechaInicio, dia);
    if (tipo === 'servicio' && p.libre && fechaServicio) {
      fecha = fechaServicio;
      dia = diasEntre(fechaInicio, fechaServicio) ?? dia;
    }
    return { dia, tipo, que, nota, fecha, hecho: tipo === 'inicio' && fechaInicio <= hoyISO() };
  });
}

// Vacas del lote que siguen en ciclo: una que ya recibió servicio, quedó
// preñada o salió del hato deja de contar sola, sin que nadie la quite.
export function vacasEnCiclo(state, lote) {
  return (lote.vacas || []).filter(c => {
    const v = state.vacas.find(x => x.chapeta === c);
    if (!v || v.estado !== 'ACTIVA') return false;
    if (state.prenez.some(p => p.chapeta === c && p.estado === 'PREÑADA')) return false;
    return !state.servicios.some(s => s.chapeta === c && (s.fecha || '') >= lote.fechaInicio);
  });
}

// Lotes en curso (con las vacas que les quedan), del más viejo al más nuevo.
export function lotesActivos(state) {
  return (state.sincronizaciones || [])
    .filter(l => l.estado === 'EN_CURSO')
    .map(l => ({ lote: l, vacas: vacasEnCiclo(state, l) }))
    .filter(x => x.vacas.length)
    .sort((a, b) => (a.lote.fechaInicio || '').localeCompare(b.lote.fechaInicio || ''));
}
export function cicloDe(state, chapeta) {
  return lotesActivos(state).find(x => x.vacas.includes(String(chapeta))) || null;
}
// El paso que sigue: el primero sin hacer (el "calor esperado" no se marca).
export function pasoSiguiente(lote) {
  const i = (lote.pasos || []).findIndex(p => !p.hecho && p.tipo !== 'calor');
  return i < 0 ? null : { ...lote.pasos[i], idx: i };
}
export const NOMBRE_PARA = { IA: 'inseminar', TE: 'transferir embrión' };

// Entre qué horas se insemina, si se anotó la hora del retiro.
export function ventanaServicio(lote) {
  const v = (PROTOCOLOS[lote.protocolo] || {}).ventana;
  const retiro = (lote.pasos || []).find(p => p.tipo === 'retiro' && p.hecho && p.hora);
  if (!v || !retiro) return null;
  const base = new Date(`${retiro.fechaHecho || retiro.fecha}T${retiro.hora}:00`);
  if (Number.isNaN(base.getTime())) return null;
  return { desde: new Date(base.getTime() + v[0] * 3600000), hasta: new Date(base.getTime() + v[1] * 3600000) };
}

export async function crearSincronizacion({ para, protocolo, fechaInicio, vacas, notas = '', fechaServicio = '' }) {
  const lote = { para, protocolo, fechaInicio, vacas: [...vacas], notas, estado: 'EN_CURSO', salieron: [],
    pasos: pasosProtocolo(protocolo, fechaInicio, fechaServicio) };
  await db.add('sincronizaciones', lote);
  const serv = lote.pasos.find(p => p.tipo === 'servicio');
  for (const c of vacas) {
    await registrarEvento('VACA', c, 'SINCRONIZACIÓN', { fecha: fechaInicio,
      causa: `Para ${NOMBRE_PARA[para]}${serv ? ' el ' + serv.fecha.split('-').reverse().join('/') : ''}` });
  }
  return lote;
}

// Marca un paso como hecho. Si el retiro se hizo otro día, lo que sigue se
// corre los mismos días (la inseminación depende del retiro, no del plan).
export async function marcarPasoCiclo(lote, idx, { fecha = hoyISO(), hora = '' } = {}) {
  const pasos = lote.pasos.map(p => ({ ...p }));
  const p = pasos[idx];
  if (!p) return;
  const corrido = diasEntre(p.fecha, fecha) || 0;
  Object.assign(p, { hecho: true, fechaHecho: fecha, ...(hora ? { hora } : {}) });
  if (corrido && p.tipo === 'retiro') {
    for (let i = idx + 1; i < pasos.length; i++) pasos[i].fecha = addDias(pasos[i].fecha, corrido);
  }
  lote.pasos = pasos;
  await db.put('sincronizaciones', lote);
}

export async function cambiarFechasCiclo(lote, fechas) {
  lote.pasos = lote.pasos.map((p, i) => (fechas[i] ? { ...p, fecha: fechas[i] } : p));
  await db.put('sincronizaciones', lote);
}

// Una vaca sale del lote (se le cayó el dispositivo, se enfermó…).
export async function sacarDelCiclo(lote, chapeta, motivo = '') {
  lote.vacas = lote.vacas.filter(c => c !== chapeta);
  lote.salieron = [...(lote.salieron || []), { chapeta, motivo, fecha: hoyISO() }];
  if (!lote.vacas.length) lote.estado = 'CANCELADA';
  await db.put('sincronizaciones', lote);
  await registrarEvento('VACA', chapeta, 'SALIÓ_DEL_CICLO', { fecha: hoyISO(), causa: motivo });
}

export async function cancelarCiclo(lote, { borrar = false } = {}) {
  if (borrar) return db.del('sincronizaciones', lote.id);
  lote.estado = 'CANCELADA';
  await db.put('sincronizaciones', lote);
}

// El día del servicio: una inseminación (o transferencia) por cada vaca que sí
// se sirvió, y el lote queda terminado. Las demás quedan anotadas como que no.
export async function servirLote(state, lote, { fecha, chapetas, material = '', raza = '' }) {
  const enCiclo = vacasEnCiclo(state, lote);
  for (const c of chapetas) {
    await db.add('servicios', { tipo: lote.para, chapeta: c, cria: '', material, raza,
      fecha, resultado: 'PENDIENTE', fechaConfirmacion: '', sincronizacion: lote.uid || '' });
    await registrarEvento('VACA', c, lote.para === 'TE' ? 'TRANSFERENCIA' : 'INSEMINACIÓN',
      { fecha, causa: ['Sincronizada', material, raza].filter(Boolean).join(' — ') });
  }
  const fuera = enCiclo.filter(c => !chapetas.includes(c));
  lote.salieron = [...(lote.salieron || []), ...fuera.map(c => ({ chapeta: c, fecha,
    motivo: lote.para === 'TE' ? 'No se transfirió' : 'No se inseminó' }))];
  lote.pasos = lote.pasos.map(p => (p.tipo === 'servicio' ? { ...p, hecho: true, fechaHecho: fecha } : p));
  lote.estado = 'TERMINADA';
  lote.fechaServicio = fecha;
  await db.put('sincronizaciones', lote);
}

// Un parto que quedó registrado SIN cría (no se le puso nombre): la cría se
// agrega después a ese mismo parto. No toca la preñez ni crea otro parto.
export async function agregarCriaAlParto({ chapeta, fechaParto, nombre, sexo, brucelosis, criaEstado = 'viva', observaciones = '' }) {
  chapeta = String(chapeta).trim();
  const viva = criaEstado === 'viva';
  await db.add('terneros', {
    nombre, sexo: sexo || '', fechaNac: fechaParto,
    codigoMadre: chapeta, activo: viva, fechaSalida: viva ? '' : fechaParto,
    tipoSalida: viva ? '' : (criaEstado === 'muerta' ? 'FALLECIDO' : 'VENDIDO'),
    brucelosis: brucelosis || 'No',
    observaciones: observaciones || 'Nacido del parto de vaca ' + chapeta,
    ultimoPeso: null, fechaUltimoPesaje: '',
  });
  await registrarEvento('TERNERO', nombre, 'NACIMIENTO', { fecha: fechaParto, causa: 'Madre: vaca ' + chapeta });
  const vaca = (await db.all('vacas')).find(v => v.chapeta === chapeta);
  if (vaca && viva) {
    vaca.criaActual = nombre;
    await db.put('vacas', vaca);
  }
  const p = (await db.all('prenez')).find(x => x.chapeta === chapeta && x.estado === 'PARIDA' && x.fechaParto === fechaParto);
  if (p && !/Cría:/.test(p.observaciones || '')) {
    p.observaciones = [p.observaciones, 'Cría: ' + nombre].filter(Boolean).join(' — ');
    await db.put('prenez', p);
  }
}
