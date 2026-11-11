// app.js — arranque, navegación entre pestañas y estado global
import * as db from './db.js';
import { initDB, loadState } from './db.js';
import { toast } from './ui.js';
import * as sync from './sync.js';
import * as logic from './logic.js';
import { abrirBuscador } from './buscar.js';
import * as dashboard from './views/dashboard.js';
import * as vacas from './views/vacas.js';
import * as toros from './views/toros.js';
import * as terneros from './views/terneros.js';
import * as reproduccion from './views/reproduccion.js';
import * as sanidad from './views/sanidad.js';
import * as pesajes from './views/pesajes.js';
import * as eventos from './views/eventos.js';
import * as respaldo from './views/respaldo.js';
import * as mas from './views/mas.js';
import { abrirRegistrar, ejecutar } from './registrar.js';

const VISTAS = { inicio: dashboard, vacas, toros, terneros, reproduccion, sanidad, pesajes, eventos, respaldo, mas };

// A qué botón de la barra de abajo pertenece cada pantalla.
const GRUPO = { inicio: 'inicio', vacas: 'animales', terneros: 'animales', toros: 'animales',
  reproduccion: 'reproduccion', mas: 'mas', sanidad: 'mas', pesajes: 'mas', eventos: 'mas', respaldo: 'mas' };
const TITULO_MAS = { sanidad: '🩺 Sanidad', pesajes: '⚖️ Pesajes', eventos: '📋 Bitácora', respaldo: '💾 Respaldo' };
let ultimoAnimales = 'vacas'; // "Animales" vuelve a la última que se miró (vacas, terneros o toros)

const ctx = {
  state: null,
  vistaActual: 'inicio',
  nav: irA,
  refresh,
  sincronizar: opciones => sincronizar(opciones),
};

async function refresh() {
  ctx.state = await loadState();
  // El nombre de la finca se puede cambiar en Ajustes.
  const h1 = document.querySelector('.topbar h1');
  if (h1) h1.textContent = '🐄 ' + logic.ajustes(ctx.state).finca;
  renderVista();
}

// ¿Está la persona escribiendo en un campo de la pantalla (un buscador)?
const escribiendoEnVista = () => {
  const f = document.activeElement;
  if (!f || !f.closest || !f.closest('#view')) return false;
  return f.tagName === 'TEXTAREA' || (f.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(f.type));
};
let redibujoPendiente = false;

/*
 * Dibuja la pestaña actual. Si alguien está escribiendo en un buscador de la
 * pantalla, NO se redibuja en ese momento (salvo que se pida con forzar):
 * redibujar reemplaza el campo y en el celular eso cierra el teclado. Se
 * redibuja un momento después de que deje de escribir.
 */
function renderVista({ forzar = false } = {}) {
  if (!forzar && escribiendoEnVista()) {
    if (!redibujoPendiente) {
      redibujoPendiente = true;
      document.activeElement.addEventListener('blur', () => setTimeout(() => {
        redibujoPendiente = false;
        if (!escribiendoEnVista()) renderVista();
      }, 400), { once: true });
    }
    return;
  }
  const el = document.getElementById('view');
  const vista = VISTAS[ctx.vistaActual] || dashboard;
  pintarSubnav();
  el.innerHTML = '';
  vista.render(el, ctx);
  window.scrollTo({ top: 0 });
}

// Debajo del encabezado: Vacas · Terneros · Toros (con cuántos hay), o el
// regreso a "Más" en sanidad, pesajes, bitácora y respaldo.
function pintarSubnav() {
  const sub = document.getElementById('subnav');
  const v = ctx.vistaActual, s = ctx.state;
  let html = '';
  if (GRUPO[v] === 'animales' && s) {
    const n = {
      vacas: s.vacas.filter(x => x.estado === 'ACTIVA' && !logic.esToro(x)).length,
      terneros: s.terneros.filter(t => t.activo).length,
      toros: s.vacas.filter(x => x.estado === 'ACTIVA' && logic.esToro(x)).length,
    };
    html = `<div class="seg">${[['vacas', 'Vacas'], ['terneros', 'Terneros'], ['toros', 'Toros']].map(([k, t]) =>
      `<button type="button" data-nav="${k}" class="${k === v ? 'on' : ''}">${t} <span class="seg-n">${n[k]}</span></button>`).join('')}</div>`;
  } else if (TITULO_MAS[v]) {
    html = `<div class="subnav-fila"><button type="button" class="subnav-volver" data-nav="mas">‹ Más</button>
      <span class="subnav-tit">${TITULO_MAS[v]}</span></div>`;
  }
  sub.innerHTML = html;
  sub.hidden = !html;
  document.documentElement.style.setProperty('--subnav-h', (html ? sub.offsetHeight : 0) + 'px');
}

function irA(nombre, opciones) {
  if (nombre === 'animales') nombre = ultimoAnimales;
  if (!VISTAS[nombre]) return;
  if (GRUPO[nombre] === 'animales') ultimoAnimales = nombre;
  ctx.vistaActual = nombre;
  ctx.opciones = opciones || null; // p. ej. { filtro: 'SIN_SERVICIO' }
  document.querySelectorAll('#bnav [data-nav]').forEach(t =>
    t.classList.toggle('on', t.dataset.nav === GRUPO[nombre]));
  renderVista({ forzar: true });
  // Al cambiar de pantalla el contenido entra suave (no al refrescar ni al filtrar).
  const vista = document.getElementById('view');
  vista.classList.remove('entra');
  void vista.offsetWidth;
  vista.classList.add('entra');
}

async function main() {
  try {
    // Antes de initDB: si llegó por enlace, el aparato ya arranca sabiendo
    // que hay nube, y no siembra datos viejos encima de los buenos.
    const porEnlace = sync.configDesdeEnlace();
    await initDB();
    await logic.depurarRepetidos();
    await refresh();
    if (db.datosActualizados) {
      toast('✅ Datos del hato actualizados a la última versión.', 'info');
    }
    if (porEnlace) {
      toast('🔗 Este dispositivo quedó conectado. Sincronizando…', 'info');
    }
    sincronizar({ silencioso: true });
  } catch (err) {
    document.getElementById('view').innerHTML =
      `<div class="card"><h2>😕 Algo falló al abrir la app</h2>
       <p style="font-size:14px;">${err.message}</p></div>`;
    return;
  }

  // ── Sincronización entre dispositivos ──────────────────────────
  // Al volver el internet y cada 5 minutos, para que la tablet y el celular
  // se mantengan al día solos.
  // Si la app YA estaba abierta, tocar el enlace de configuración solo cambia
  // el # y el navegador no recarga: sin esto no pasaría nada y la clave se
  // quedaría a la vista en la dirección.
  window.addEventListener('hashchange', () => {
    if (sync.configDesdeEnlace()) location.reload();
  });

  window.addEventListener('online', () => sincronizar({ silencioso: true }));
  window.addEventListener('offline', () => pintarEstadoSync());
  setInterval(() => sincronizar({ silencioso: true }), 5 * 60 * 1000);

  // La barra de pestañas se pega justo debajo del encabezado, mida lo que mida
  const ajustarTopbar = () => {
    const h = document.querySelector('.topbar').offsetHeight;
    document.documentElement.style.setProperty('--topbar-h', h + 'px');
  };
  ajustarTopbar();
  window.addEventListener('resize', ajustarTopbar);

  // Al rotar el celular, re-dibujar la vista para que las gráficas se acomoden
  // al nuevo ANCHO. Solo si cambió el ancho: en Android, abrir el teclado
  // achica el ALTO de la ventana y dispara 'resize'; redibujar ahí reemplazaba
  // el buscador y cerraba el teclado apenas se abría (el error de Terneros).
  let reflowT;
  let anchoPrevio = window.innerWidth;
  const reflow = () => {
    clearTimeout(reflowT);
    reflowT = setTimeout(() => {
      if (window.innerWidth === anchoPrevio) return;
      anchoPrevio = window.innerWidth;
      renderVista();
    }, 180);
  };
  window.addEventListener('resize', reflow);
  window.addEventListener('orientationchange', reflow);

  // Navegación: barra de abajo, Vacas · Terneros · Toros y "‹ Más".
  for (const id of ['bnav', 'subnav']) {
    document.getElementById(id).addEventListener('click', e => {
      const b = e.target.closest('[data-nav]');
      if (b) irA(b.dataset.nav);
    });
  }
  document.getElementById('btn-registrar').addEventListener('click', () => abrirRegistrar(ctx));
  // Lupa de la cabecera: buscar cualquier animal desde cualquier pantalla.
  document.getElementById('btn-buscar').addEventListener('click', () => abrirBuscador(ctx));

  // Con el teclado abierto en el celular la barra de abajo estorba (se sube
  // encima del teclado y tapa el campo): se esconde mientras se escribe.
  const esCampo = n => n && n.matches && n.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select');
  document.addEventListener('focusin', e => { if (esCampo(e.target)) document.body.classList.add('escribiendo'); });
  document.addEventListener('focusout', () => setTimeout(() => {
    if (!esCampo(document.activeElement)) document.body.classList.remove('escribiendo');
  }, 120));

  // Accesos directos del ícono de la app (mantenerlo presionado): ?a=parto…
  const accion = new URLSearchParams(location.search).get('a');
  if (accion) {
    history.replaceState(null, '', location.pathname);
    if (accion === 'buscar') abrirBuscador(ctx); else ejecutar(accion, ctx);
  }

  // Service worker para funcionar sin internet
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // Cuando entra una versión nueva de la app, recargar una sola vez para que
    // el usuario la vea de inmediato (sin tener que abrirla dos veces).
    let recargando = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (recargando) return;
      recargando = true;
      location.reload();
    });
    navigator.serviceWorker.register('sw.js').catch(() => { /* opcional */ });
  }
}

// Sincroniza y refresca la pantalla si llegaron datos nuevos de otro aparato.
// (El candado contra dos corridas a la vez vive en sync.js.)
export async function sincronizar({ silencioso = false } = {}) {
  if (!sync.haySync()) { pintarEstadoSync(); return null; }
  pintarEstadoSync('trabajando');
  try {
    let r = await sync.sincronizar();
    if (r && r.ok) {
      // Lo que dos aparatos registraron igual al mismo tiempo se deja una vez,
      // y ese arreglo se sube de una.
      const repetidos = await logic.depurarRepetidos();
      if (repetidos) {
        const r2 = await sync.sincronizar();
        r = { ...r2, bajados: (r.bajados || 0) + repetidos };
      }
      if (r.bajados > 0) {
        await refresh();
        toast(`🔄 Llegaron ${r.bajados} cambio(s) de otro dispositivo.`, 'info');
      } else if (!silencioso) {
        toast(r.errorSubida ? 'Se bajó lo nuevo, pero no se pudo subir lo de aquí: ' + r.errorSubida
          : '🔄 Todo está al día.', r.errorSubida ? 'error' : 'info');
      }
    } else if (!silencioso && r) {
      toast(r.motivo === 'sin-internet'
        ? 'Sin internet: se sincronizará cuando vuelva la señal.'
        : 'La sincronización no está configurada.', 'info');
    }
    pintarEstadoSync();
    return r;
  } catch (err) {
    if (!silencioso) toast('No se pudo sincronizar: ' + err.message, 'error');
    pintarEstadoSync('error');
    return null;
  }
}

// Pastilla en la cabecera: que se vea de un vistazo si los aparatos están al
// día. Un problema silencioso de semanas es peor que un aviso feo.
async function pintarEstadoSync(modo) {
  const pill = document.getElementById('sync-pill');
  if (!pill) return;
  if (!sync.haySync()) { pill.hidden = true; return; }
  pill.hidden = false;
  pill.className = 'sync-pill';
  if (modo === 'trabajando') { pill.textContent = '🔄 sincronizando…'; return; }
  if (!navigator.onLine) { pill.textContent = '📴 sin señal'; pill.classList.add('off'); return; }
  const [ok, err, pend] = await Promise.all([sync.ultimaSync(), sync.ultimoError(), sync.pendientesDeSubir()]);
  const horas = ok ? (Date.now() - Date.parse(ok)) / 36e5 : Infinity;
  if (modo === 'error' || err || horas > 24) {
    pill.classList.add('mal');
    pill.textContent = ok ? `⚠️ sin sincronizar desde ${new Date(ok).toLocaleDateString('es-CO')}` : '⚠️ no sincroniza';
    pill.title = err ? err.error : 'Revisa el internet o la configuración en Respaldo';
  } else {
    pill.textContent = pend ? `☁️ ${pend} por subir` : '☁️ al día';
    pill.title = 'Última sincronización: ' + new Date(ok).toLocaleString('es-CO');
  }
}

main();
