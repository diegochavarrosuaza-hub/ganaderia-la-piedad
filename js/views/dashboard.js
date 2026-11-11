// Vista Inicio — el tablero de control del hato
import { fmtFecha, esc, mesLabel } from '../util.js';
import { columnChart, hbarChart, attachTooltips } from '../charts.js';
import { kpisHato, nacimientosPorMes, geneticasHato, alertas, TIPO_SERVICIO, preñecesCruzadas } from '../logic.js';
import { imprimir, construirInformeGeneral } from '../print.js';
import { abrirFichaVaca } from '../fichas.js';
import { formParto } from '../forms.js';
import { fechaDia } from '../ciclo.js';

export function render(el, ctx) {
  const { state } = ctx;
  const hato = kpisHato(state);
  const al = alertas(state);
  const nacimientos = nacimientosPorMes(state, 12);
  const geneticas = geneticasHato(state);

  al.cruzadas = preñecesCruzadas(state);
  const nAlertas = al.cruzadas.length + al.partosVencidos.length + al.partosProximos.length
    + al.serviciosPorConfirmar.length + al.reaplicaciones.length + al.preparto.length + al.ciclo.length;

  el.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card clickable" data-nav="vacas">
        <div class="kpi-val">${hato.vacasActivas}</div>
        <div class="kpi-label">🐄 Vacas activas</div>
      </div>
      <div class="kpi-card pink clickable" data-nav="reproduccion">
        <div class="kpi-val">${hato.prenadas}</div>
        <div class="kpi-label">🤰 Preñadas</div>
      </div>
      <div class="kpi-card blue clickable" data-nav="terneros">
        <div class="kpi-val">${hato.ternerosVivos}</div>
        <div class="kpi-label">🐮 Terneros vivos</div>
      </div>
      <div class="kpi-card ${hato.sinServicio ? 'yellow' : ''} clickable" data-sinservicio>
        <div class="kpi-val">${hato.sinServicio}</div>
        <div class="kpi-label">⏰ Sin servicio</div>
        <div class="kpi-sub">${hato.sinServicio ? 'ya pasó el descanso, sin monta ni IA' : 'todas en proceso ✔'}</div>
      </div>
      <div class="kpi-card clickable" data-nav="toros">
        <div class="kpi-val">${hato.toros}</div>
        <div class="kpi-label">🐂 Toros</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-val">${hato.totalAnimales}</div>
        <div class="kpi-label">🌳 Animales en total</div>
        <div class="kpi-sub">${hato.vacasVendidas + hato.ternerosVendidos} vendidos histórico</div>
      </div>
    </div>

    <div class="para-hoy">
      <h2 class="sec-tit">🔔 Para hoy <span class="h2-note">${nAlertas ? nAlertas + ' avisos' : 'todo al día'}</span></h2>
      ${renderAlertas(al)}
    </div>

    <div class="fab-row">
      <button class="btn btn-ghost btn-sm" id="btn-informe">🖨️ Informe general (PDF)</button>
    </div>

    <div class="grid-2">
      <div class="card">
        <h2>🍼 Nacimientos por mes <span class="h2-note">últimos 12 meses</span></h2>
        ${columnChart(nacimientos.map(m => ({
          label: mesLabel(m.key),
          value: m.value,
          tip: mesLabel(m.key) + ': ' + m.value + ' nacimiento(s)',
        })), { money: false })}
      </div>
      <div class="card">
        <h2>🧬 Genética del hato <span class="h2-note">vacas activas</span></h2>
        ${hbarChart(geneticas, { money: false })}
      </div>
    </div>
  `;

  attachTooltips(el);
  // La tarjeta de "sin servicio" lleva a Vacas con ese filtro puesto
  const cardSS = el.querySelector('[data-sinservicio]');
  if (cardSS) cardSS.onclick = () => ctx.nav('vacas', { filtro: 'SIN_SERVICIO' });
  el.querySelector('#btn-informe').onclick = () =>
    imprimir('informe-la-piedad', 'Informe general de la finca', construirInformeGeneral(state));
  el.querySelectorAll('[data-nav]').forEach(k =>
    k.addEventListener('click', () => ctx.nav(k.dataset.nav)));
  // Cada aviso abre la vaca de la que habla: de ahí se resuelve de una vez.
  el.querySelectorAll('.alert-item[data-vaca]').forEach(a =>
    a.addEventListener('click', e => { if (!e.target.closest('button')) abrirFichaVaca(a.dataset.vaca, ctx); }));
  el.querySelectorAll('[data-ciclo]').forEach(a =>
    a.addEventListener('click', () => ctx.nav('reproduccion', { seg: 'ciclo' })));
  el.querySelectorAll('[data-parto]').forEach(b =>
    b.addEventListener('click', e => { e.stopPropagation(); formParto(b.dataset.parto, ctx); }));
  el.querySelectorAll('details[data-grupo]').forEach(d =>
    d.addEventListener('toggle', () => abiertos.set(d.dataset.grupo, d.open)));
}

// Grupos que la persona abrió o cerró (se recuerdan mientras la app esté abierta).
const abiertos = new Map();

/*
 * Los avisos van agrupados por tipo, cada grupo en una fila que se abre:
 * "28 por palpar" ocupa una línea en vez de 28. Los urgentes (partos atrasados,
 * preñeces repetidas) salen abiertos.
 */
function renderAlertas(al) {
  const cuandoCiclo = d => (d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : d === -1 ? 'Era ayer' : `Atrasado ${-d} días`);
  const grupos = [
    // Lo de las vacas en ciclo va primero y abierto: es lo único que tiene día y hora.
    { id: 'ciclo', tono: 'ciclo', titulo: 'Vacas en ciclo', abierto: true,
      items: al.ciclo.map(c => `<div class="alert-item alert-ciclo" data-ciclo title="Abrir el lote">
        <span class="alert-ico">🗓️</span>
        <span class="alert-txt"><span><b>${cuandoCiclo(c.dias)}: ${esc(c.paso.que.toLowerCase())}</b> · ${c.vacas.length === 1 ? '1 vaca' : c.vacas.length + ' vacas'} (${c.vacas.map(esc).join(' · ')})</span>
        <small class="alert-extra">${fechaDia(c.paso.fecha)} · lote del ${fmtFecha(c.lote.fechaInicio)} ›</small></span></div>`),
      vacas: al.ciclo.map(c => `${cuandoCiclo(c.dias).toLowerCase()}: ${c.paso.que.toLowerCase()}`) },
    { id: 'cruzadas', tono: 'critical', titulo: 'Preñeces repetidas', abierto: true,
      items: al.cruzadas.map(c => alerta('critical', '⚠️', `Vaca <b>${esc(c.chapeta)}</b> figura con <b>${c.lista.length} preñeces</b> a la vez`,
        'ábrela y corrige la que sobra', c.chapeta)), vacas: al.cruzadas.map(c => c.chapeta) },
    { id: 'vencidos', tono: 'critical', titulo: 'Partos atrasados', abierto: true,
      items: al.partosVencidos.map(p => alerta('critical', '🐄', `Vaca <b>${esc(p.chapeta)}</b>: el parto estaba previsto para el ${fmtFecha(p.fechaProbParto)}`,
        `hace ${-p.dias} días — regístralo o revisa`, p.chapeta, true)), vacas: al.partosVencidos.map(p => p.chapeta) },
    { id: 'proximos', tono: 'pink', titulo: 'Partos en los próximos días',
      items: al.partosProximos.map(p => alerta('pink', '🍼', `Vaca <b>${esc(p.chapeta)}</b>: parto probable el ${fmtFecha(p.fechaProbParto)}`,
        p.dias === 0 ? '¡hoy!' : `en ${p.dias} días`, p.chapeta, true)),
      vacas: al.partosProximos.map(p => `${p.chapeta} (${p.dias === 0 ? 'hoy' : p.dias + ' d'})`) },
    { id: 'preparto', tono: 'warning', titulo: 'Entrar a preparto',
      items: al.preparto.map(p => alerta('warning', '🌾', `Vaca <b>${esc(p.chapeta)}</b>: ya va siendo hora del preparto`,
        p.dias === 0 ? 'pare hoy' : `pare en ${p.dias} días`, p.chapeta)), vacas: al.preparto.map(p => p.chapeta) },
    { id: 'palpar', tono: 'info', titulo: 'Por palpar', sub: 'monta o servicio sin confirmar',
      items: al.serviciosPorConfirmar.map(s => alerta('info', '🩺', `Vaca <b>${esc(s.chapeta)}</b>: ${TIPO_SERVICIO[s.tipo] || 'servicio'} del ${fmtFecha(s.fecha)} sin confirmar`,
        `hace ${s.dias} días — toca palpar`, s.chapeta)), vacas: al.serviciosPorConfirmar.map(s => s.chapeta) },
    { id: 'sanidad', tono: 'warning', titulo: 'Sanidad',
      items: al.reaplicaciones.map(t => alerta(t.dias < 0 ? 'critical' : 'warning', '🩺',
        `Reaplicar <b>${esc(t.producto)}</b> (${esc(t.aplicadoA)})`,
        t.dias < 0 ? `atrasado ${-t.dias} días` : (t.dias === 0 ? '¡hoy!' : `en ${t.dias} días`))),
      vacas: al.reaplicaciones.map(t => t.producto) },
  ].filter(g => g.items.length);

  if (!grupos.length) {
    return `<div class="empty-note">✅ No hay pendientes: ni partos cercanos ni servicios sin confirmar.</div>`;
  }
  return grupos.map(g => {
    const abierto = abiertos.has(g.id) ? abiertos.get(g.id) : !!g.abierto;
    const unicas = [...new Set(g.vacas)];
    const muestra = unicas.slice(0, 4).join(' · ') + (unicas.length > 4 ? ' · …' : '');
    return `<details class="av-grupo av-${g.tono}" data-grupo="${g.id}"${abierto ? ' open' : ''}>
      <summary>
        <span class="av-n">${g.items.length}</span>
        <span class="av-tit">${esc(g.titulo)}<small>${esc(g.sub ? g.sub + ' · ' + muestra : muestra)}</small></span>
        <span class="av-flecha" aria-hidden="true">▾</span>
      </summary>
      <div class="alert-list">${g.items.join('')}</div>
    </details>`;
  }).join('');
}

function alerta(tipo, ico, html, extra, chapeta = '', parto = false) {
  return `<div class="alert-item alert-${tipo}"${chapeta ? ` data-vaca="${esc(chapeta)}" title="Abrir la vaca"` : ''}>
    <span class="alert-ico">${ico}</span>
    <span class="alert-txt"><span>${html}</span><small class="alert-extra">${esc(extra)}${chapeta && !parto ? ' ›' : ''}</small></span>
    ${parto ? `<button type="button" class="btn btn-pink btn-sm" data-parto="${esc(chapeta)}">🍼 Parto</button>` : ''}
  </div>`;
}
