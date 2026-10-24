// Vista Inicio — el tablero de control del hato
import { fmtFecha, esc, mesLabel } from '../util.js';
import { columnChart, hbarChart, attachTooltips } from '../charts.js';
import { kpisHato, nacimientosPorMes, geneticasHato, alertas, TIPO_SERVICIO, preñecesCruzadas } from '../logic.js';
import { imprimir, construirInformeGeneral } from '../print.js';
import { abrirFichaVaca } from '../fichas.js';

export function render(el, ctx) {
  const { state } = ctx;
  const hato = kpisHato(state);
  const al = alertas(state);
  const nacimientos = nacimientosPorMes(state, 12);
  const geneticas = geneticasHato(state);

  al.cruzadas = preñecesCruzadas(state);
  const nAlertas = al.cruzadas.length + al.partosVencidos.length + al.partosProximos.length
    + al.serviciosPorConfirmar.length + al.reaplicaciones.length + al.preparto.length;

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

    <div class="fab-row">
      <button class="btn btn-ghost btn-sm" id="btn-informe">🖨️ Informe general (PDF)</button>
    </div>

    <div class="card">
      <h2>🔔 Para hoy <span class="h2-note">${nAlertas ? nAlertas + ' avisos' : 'todo al día'}</span></h2>
      <div class="alert-list">${renderAlertas(al)}</div>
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
    a.addEventListener('click', () => abrirFichaVaca(a.dataset.vaca, ctx)));
}

function renderAlertas(al) {
  const items = [];

  // Dos preñeces activas distintas para la misma vaca: hay que decidir cuál vale.
  for (const c of al.cruzadas) {
    items.push(alerta('critical', '⚠️', `Vaca <b>${esc(c.chapeta)}</b> figura con <b>${c.lista.length} preñeces</b> a la vez`,
      'ábrela y corrige la que sobra', c.chapeta));
  }
  for (const p of al.partosVencidos) {
    items.push(alerta('critical', '🐄', `Vaca <b>${esc(p.chapeta)}</b>: el parto estaba previsto para el ${fmtFecha(p.fechaProbParto)}`,
      `hace ${-p.dias} días — regístralo o revisa`, p.chapeta));
  }
  for (const p of al.partosProximos) {
    items.push(alerta('pink', '🍼', `Vaca <b>${esc(p.chapeta)}</b>: parto probable el ${fmtFecha(p.fechaProbParto)}`,
      p.dias === 0 ? '¡hoy!' : `en ${p.dias} días`, p.chapeta));
  }
  for (const p of al.preparto) {
    items.push(alerta('warning', '🌾', `Vaca <b>${esc(p.chapeta)}</b>: ya va siendo hora del preparto`,
      p.dias === 0 ? 'pare hoy' : `pare en ${p.dias} días`, p.chapeta));
  }
  for (const s of al.serviciosPorConfirmar) {
    items.push(alerta('info', '🩺', `Vaca <b>${esc(s.chapeta)}</b>: ${TIPO_SERVICIO[s.tipo] || 'servicio'} del ${fmtFecha(s.fecha)} sin confirmar`,
      `hace ${s.dias} días — toca palpar`, s.chapeta));
  }
  for (const t of al.reaplicaciones) {
    items.push(alerta(t.dias < 0 ? 'critical' : 'warning', '🩺',
      `Reaplicar <b>${esc(t.producto)}</b> (${esc(t.aplicadoA)})`,
      t.dias < 0 ? `atrasado ${-t.dias} días` : (t.dias === 0 ? '¡hoy!' : `en ${t.dias} días`)));
  }

  if (!items.length) {
    return `<div class="empty-note">✅ No hay pendientes: ni partos cercanos ni servicios sin confirmar.</div>`;
  }
  return items.join('');
}

function alerta(tipo, ico, html, extra, chapeta = '') {
  return `<div class="alert-item alert-${tipo}"${chapeta ? ` data-vaca="${esc(chapeta)}" title="Abrir la vaca"` : ''}>
    <span class="alert-ico">${ico}</span>
    <span>${html}</span>
    <span class="alert-extra">${esc(extra)}${chapeta ? ' ›' : ''}</span>
  </div>`;
}
