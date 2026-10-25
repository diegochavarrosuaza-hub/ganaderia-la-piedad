// Vista Más — lo que no se usa a diario (sanidad, pesajes, respaldo, informes)
// y la bitácora de todo lo que se anota en la finca.
import { esc } from '../util.js';
import { imprimir, construirInformeGeneral } from '../print.js';
import * as eventos from './eventos.js';

export function render(el, ctx) {
  const { state } = ctx;
  const tiles = [
    { nav: 'sanidad', ico: '🩺', titulo: 'Sanidad', sub: `${(state.productos || []).length} vacuna(s) o producto(s)` },
    { nav: 'pesajes', ico: '⚖️', titulo: 'Pesajes', sub: `${(state.pesajes || []).length} registrados` },
    { nav: 'respaldo', ico: '💾', titulo: 'Respaldo', sub: 'copias, nube y ajustes' },
    { id: 'informe', ico: '🖨️', titulo: 'Informe general', sub: 'PDF de toda la finca' },
  ];
  el.innerHTML = `
    <div class="mas-grid">${tiles.map(t => `
      <button type="button" class="mas-tile" ${t.nav ? `data-nav="${t.nav}"` : `id="mas-${t.id}"`}>
        <span class="mas-ico">${t.ico}</span><b>${esc(t.titulo)}</b><small>${esc(t.sub)}</small>
      </button>`).join('')}</div>
    <h2 class="sec-tit">📋 Bitácora</h2>
    <div id="mas-bitacora"></div>`;
  el.querySelectorAll('[data-nav]').forEach(b => b.addEventListener('click', () => ctx.nav(b.dataset.nav)));
  el.querySelector('#mas-informe').onclick = () =>
    imprimir('informe-la-piedad', 'Informe general de la finca', construirInformeGeneral(state));
  eventos.render(el.querySelector('#mas-bitacora'), ctx);
}
