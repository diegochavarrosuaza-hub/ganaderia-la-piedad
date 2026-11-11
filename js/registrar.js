// registrar.js — el botón ➕ del centro de la barra de abajo: todo lo que se
// anota en la finca sale de un solo lugar, en vez de botones repetidos en cada
// pestaña. Cada opción pregunta primero la vaca (o la trae ya elegida).
import { esc } from './util.js';
import { openModal, closeModal, preguntar, comoHoja } from './ui.js';
import * as forms from './forms.js';
import { iniciarRonda } from './fotos.js';
import { elegirVaca } from './buscar.js';
import { pesajeMasivo } from './views/pesajes.js';
import { formSincronizar } from './ciclo.js';

const tienePendientes = (ctx, v) =>
  ctx.state.servicios.some(s => s.chapeta === v.chapeta && s.resultado === 'PENDIENTE');

export const ACCIONES = [
  { id: 'parto', ico: '🍼', titulo: 'Parto', detalle: 'cría nueva y cierra la preñez',
    run: ctx => forms.formParto('', ctx) },
  { id: 'palpacion', ico: '🩺', titulo: 'Palpación', detalle: 'preñada o vacía', run: async ctx => {
      const r = await preguntar({ titulo: '🩺 Palpación o preñez', hoja: true, opciones: [
        { valor: 'palpar', texto: '🩺 Palpación de una monta o servicio', detalle: 'la vaca tiene una monta, inseminación o transferencia pendiente' },
        { valor: 'directa', texto: '🤰 Preñez sin servicio registrado', detalle: 'está preñada y no quedó anotado cómo' },
      ] });
      if (r === 'directa') return forms.formPrenez('', ctx);
      if (r !== 'palpar') return;
      const c = await elegirVaca(ctx, { titulo: '🩺 ¿A cuál vaca palparon?', filtro: v => tienePendientes(ctx, v),
        vacio: 'Ninguna vaca tiene montas ni servicios pendientes de palpar.' });
      if (c) forms.formPalpacion(c, ctx);
    } },
  { id: 'servicio', ico: '🐂', titulo: 'Servicio', detalle: 'monta, inseminación o transferencia', run: async ctx => {
      const t = await preguntar({ titulo: '¿Qué servicio?', hoja: true, opciones: [
        { valor: 'MN', texto: '🐂 Monta con toro' },
        { valor: 'IA', texto: '💉 Inseminación' },
        { valor: 'TE', texto: '🔬 Transferencia de embrión' },
      ] });
      if (t) forms.formServicio(t, ctx);
    } },
  { id: 'ciclo', ico: '🗓️', titulo: 'Poner en ciclo', detalle: 'sincronizar para inseminar o transferir',
    run: ctx => formSincronizar(ctx) },
  { id: 'pesaje', ico: '⚖️', titulo: 'Pesaje', detalle: 'uno o día de báscula', run: async ctx => {
      const r = await preguntar({ titulo: '⚖️ Pesaje', hoja: true, opciones: [
        { valor: 'uno', texto: '⚖️ Pesar un ternero' },
        { valor: 'masivo', texto: '📋 Día de báscula', detalle: 'todos los terneros vivos en una sola lista' },
      ] });
      if (r === 'uno') forms.formPesaje(ctx);
      else if (r === 'masivo') pesajeMasivo(ctx);
    } },
  { id: 'vacuna', ico: '💉', titulo: 'Vacuna o producto', detalle: 'a uno o a varios animales',
    run: ctx => forms.formAplicacion(ctx) },
  { id: 'ternero', ico: '🐮', titulo: 'Ternero', detalle: 'nacido aquí o traído de afuera',
    run: ctx => forms.formNuevoTernero(ctx) },
  { id: 'vaca', ico: '🐄', titulo: 'Vaca nueva', detalle: 'compra o novilla que entra',
    run: ctx => forms.formNuevaVaca(ctx) },
  { id: 'fotos', ico: '📷', titulo: 'Ronda de fotos', detalle: 'una foto tras otra',
    run: ctx => iniciarRonda(ctx, 'vacas') },
];

export function abrirRegistrar(ctx) {
  const modal = comoHoja(openModal({
    title: '¿Qué vas a registrar?',
    bodyHTML: `<div class="reg-grid">${ACCIONES.map(a => `
      <button type="button" class="reg-op" data-accion="${a.id}">
        <span class="reg-ico">${a.ico}</span>
        <span><b>${esc(a.titulo)}</b><small>${esc(a.detalle)}</small></span>
      </button>`).join('')}</div>`,
  }));
  modal.querySelectorAll('[data-accion]').forEach(b => b.addEventListener('click', () => {
    closeModal();
    ejecutar(b.dataset.accion, ctx);
  }));
}

// También lo usan los accesos directos del ícono de la app (?a=parto).
export function ejecutar(id, ctx) {
  const a = ACCIONES.find(x => x.id === id);
  if (a) a.run(ctx);
}
