// PMV de coordinación de motomandados (Integradora, Grupo A, Bina 04).
// Recorrido central: comercio publica → motomandado acepta → pedido listo → recogido → entregado.
// Persistencia: Firebase Firestore si config.js trae credenciales; si no, modo local (localStorage) solo para pruebas.
import { CONFIG } from './config.js';

const VERSION = 'v1.2';
const $ = (s, el = document) => el.querySelector(s);
const ESTADOS = { publicada: 'Publicada', aceptada: 'Aceptada', recogida: 'Recogida', entregada: 'Entregada', cancelada: 'Cancelada' };
const EVENTOS = { creada: 'Solicitud creada', aceptada: 'Aceptada por motomandado', listo: 'Pedido listo para recoger', recogida: 'Recogida por motomandado', entregada: 'Entregada', cancelada: 'Cancelada', incidencia: 'Incidencia reportada' };

// ---------- Almacenamiento ----------
function nuevoId() {
  const t = new Date();
  const p = n => String(n).padStart(2, '0');
  return `S${p(t.getMonth() + 1)}${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
}

class LocalStore {
  constructor() { this.k = 'motomandados_pmv_v1'; this.subs = []; addEventListener('storage', e => { if (e.key === this.k) this.emit(); }); }
  get modo() { return 'local'; }
  leer() { try { return JSON.parse(localStorage.getItem(this.k)) || { sol: {}, ev: [] }; } catch { return { sol: {}, ev: [] }; } }
  escribir(d) { localStorage.setItem(this.k, JSON.stringify(d)); this.emit(); }
  emit() { const d = this.leer(); this.subs.forEach(f => f(Object.values(d.sol), d.ev)); }
  subscribe(f) { this.subs.push(f); this.emit(); }
  async crear(s) { const d = this.leer(); d.sol[s.id] = s; d.ev.push(ev(s.id, 'creada', s.comercio, s.demo)); this.escribir(d); }
  async cambiar(id, cambios, evento, alias, precond) {
    const d = this.leer(); const s = d.sol[id];
    if (!s) throw new Error('La solicitud ya no existe.');
    const msg = precond && precond(s); if (msg) throw new Error(msg);
    Object.assign(s, cambios); d.ev.push(ev(id, evento, alias, s.demo)); this.escribir(d);
  }
}

class FirebaseStore {
  async init(cfg) {
    const app = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js');
    this.fs = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js');
    this.db = this.fs.getFirestore(app.initializeApp(cfg));
    return this;
  }
  get modo() { return 'nube'; }
  subscribe(f) {
    const { collection, onSnapshot, query, orderBy } = this.fs;
    let sol = [], evs = [];
    const fallo = e => toast('No se pudo leer la base de datos: ' + e.message, true);
    onSnapshot(collection(this.db, 'solicitudes'), q => { sol = q.docs.map(d => d.data()); f(sol, evs); }, fallo);
    onSnapshot(query(collection(this.db, 'eventos'), orderBy('ts')), q => { evs = q.docs.map(d => d.data()); f(sol, evs); }, fallo);
  }
  async crear(s) {
    const { doc, writeBatch, collection } = this.fs;
    const b = writeBatch(this.db);
    b.set(doc(this.db, 'solicitudes', s.id), s);
    b.set(doc(collection(this.db, 'eventos')), ev(s.id, 'creada', s.comercio, s.demo));
    await b.commit();
  }
  async cambiar(id, cambios, evento, alias, precond) {
    const { doc, runTransaction, collection } = this.fs;
    await runTransaction(this.db, async tx => {
      const ref = doc(this.db, 'solicitudes', id);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('La solicitud ya no existe.');
      const msg = precond && precond(snap.data()); if (msg) throw new Error(msg);
      tx.update(ref, cambios);
      tx.set(doc(collection(this.db, 'eventos')), ev(id, evento, alias, snap.data().demo));
    });
  }
}

function ev(id, tipo, alias, demo) { return { ts: new Date().toISOString(), solicitud: id, evento: tipo, alias, demo: !!demo, version: VERSION }; }

// ---------- Estado de la interfaz ----------
let store, usuario = null, sols = [], evs = [], tab = 'trabajo', formAbierto = false;
try { usuario = JSON.parse(sessionStorage.getItem('motomandados_usuario')); } catch { usuario = null; }

const ico = (n, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
function toast(t, bad = false) {
  const el = $('#toast'); el.textContent = t; el.className = 'toast' + (bad ? ' bad' : ''); el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, bad ? 6000 : 3000);
}
const hora = iso => iso ? new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : '';
const fechaHora = iso => new Date(iso).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const min = (a, b) => (a && b) ? Math.round((new Date(b) - new Date(a)) / 6000) / 10 : null;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const esDemo = a => /^DEMO/i.test(a);
const hace = iso => { const m = Math.floor((Date.now() - new Date(iso)) / 60000); return m < 1 ? 'hace menos de un minuto' : m === 1 ? 'hace 1 minuto' : m < 60 ? `hace ${m} minutos` : `hace ${Math.floor(m / 60)} h`; };

// Diálogo propio (sustituye confirm/prompt del navegador)
function dialogo({ titulo, texto, pedirTexto = false, ok = 'Confirmar' }) {
  const d = $('#dlg');
  $('#dlg-t').textContent = titulo; $('#dlg-p').textContent = texto; $('#dlg-ok').textContent = ok;
  const ta = $('#dlg-txt'); ta.hidden = !pedirTexto; ta.value = '';
  return new Promise(res => {
    d.addEventListener('close', () => res(d.returnValue === 'ok' ? (pedirTexto ? ta.value.trim() : true) : null), { once: true });
    d.returnValue = ''; d.showModal(); (pedirTexto ? ta : $('#dlg-ok')).focus();
  });
}

function vista() {
  const seg = new URLSearchParams(location.search).get('s');
  $('#v-seg').hidden = !seg; $('#v-entrada').hidden = !!seg || !!usuario; $('#v-app').hidden = !!seg || !usuario;
  $('#tabbar').hidden = !!seg || !usuario; $('#user-chip').hidden = !!seg || !usuario;
  if (seg) return pintarSeguimiento(seg);
  if (!usuario) return;
  const com = usuario.rol === 'comercio';
  $('#quien').textContent = usuario.alias;
  $('#rol-txt').textContent = com ? 'Comercio' : 'Repartidor';
  $('#avatar').innerHTML = ico(com ? 'store' : 'moto');
  $('#titulo').textContent = com ? 'Mis entregas' : 'Servicios disponibles';
  $('#subtitulo').textContent = com ? 'Coordinación local de entregas' : 'Solicitudes publicadas por los comercios';
  $('#loc').hidden = com;
  $('#abrir-nueva').hidden = !com || formAbierto;
  $('#f-nueva').hidden = !com || !formAbierto;
  document.querySelectorAll('.tabbar button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab));
  $('#t-trabajo').hidden = tab !== 'trabajo'; $('#t-registro').hidden = tab !== 'registro';
  pintarLista(); pintarRegistro();
}

const CHIP = { publicada: ['Buscando repartidor', ''], aceptada: ['Repartidor asignado', ''], recogida: ['En camino', ''], entregada: ['Entregado', 'green'], cancelada: ['Cancelada', 'red'] };
const fila = (icono, etiqueta, valor) => `<div class="rowi">${ico(icono)}<div><small>${etiqueta}</small><span>${valor}</span></div></div>`;

function tarjeta(s) {
  const com = usuario.rol === 'comercio';
  const acc = acciones(s).map(([k, t, cls]) => `<button class="btn ${cls || 'outline'}" data-acc="${k}" data-id="${s.id}">${t}</button>`);
  const link = `${location.origin}${location.pathname}?s=${s.id}`;
  const abierta = !['entregada', 'cancelada'].includes(s.estado);
  const [txt, cls] = CHIP[s.estado];
  const listo = abierta ? (s.listoEn ? '<span class="chip green">Pedido listo</span>' : '<span class="chip amber">Aún no está listo</span>') : '';
  const tiempos = [`Creada ${hora(s.creado)}`, s.aceptadoEn && `Aceptada ${hora(s.aceptadoEn)} (${min(s.creado, s.aceptadoEn)} min)`, s.recogidoEn && `Recogida ${hora(s.recogidoEn)}`, s.entregadoEn && `Entregada ${hora(s.entregadoEn)}`].filter(Boolean);
  return `<article class="sol">
    <div class="sol-top"><h3>Servicio #${esc(s.id.slice(6))}</h3><span class="chips">${s.demo ? '<span class="chip demo">DEMO</span>' : ''}<span class="chip ${cls}">${txt}</span></span></div>
    ${abierta ? `<div class="sol-top"><span>${listo}</span><span class="precio">Tarifa $${s.tarifa}</span></div>` : ''}
    <div class="rows">
      ${fila('store', 'Recolección', esc(s.comercio))}
      ${fila('pin', 'Entrega', esc(s.zona))}
      ${fila('box', 'Referencias', esc(s.ref))}
      ${s.moto ? fila('moto', 'Repartidor asignado', esc(s.moto)) : s.estado === 'publicada' ? fila('clock', 'Publicada', hace(s.creado)) : ''}
    </div>
    <div class="times">${tiempos.map(t => `<span>${t}</span>`).join('')}</div>
    ${s.incidencia ? `<div class="incid">Incidencia: ${esc(s.incidencia)}</div>` : ''}
    ${acc.length ? `<div class="${acc.length > 1 ? 'acc2' : 'acc'}">${acc.join('')}</div>` : ''}
    ${com && s.estado !== 'cancelada' ? `<div class="acc2"><a class="btn outline sm" href="${link}" target="_blank" rel="noopener">${ico('share')}Ver seguimiento</a><button class="btn outline sm" data-copiar="${link}">Copiar enlace</button></div>` : ''}
  </article>`;
}

function grupo(titulo, lista, vacio) {
  return `<div class="sec-h"><h2>${titulo}</h2><span>${lista.length} ${lista.length === 1 ? 'servicio' : 'servicios'}</span></div>` +
    (lista.length ? lista.map(tarjeta).join('') : `<div class="vacio">${ico('moto')}${vacio}</div>`);
}

function pintarLista() {
  const ord = (a, b) => b.creado.localeCompare(a.creado);
  if (usuario.rol === 'comercio') {
    const mias = sols.filter(s => s.comercio === usuario.alias).sort(ord);
    const curso = mias.filter(s => !['entregada', 'cancelada'].includes(s.estado));
    const cerr = mias.filter(s => ['entregada', 'cancelada'].includes(s.estado));
    $('#lista').innerHTML = grupo('Entregas en curso', curso, 'No tienes entregas en curso.') + (cerr.length ? grupo('Entregas recientes', cerr, '') : '');
  } else {
    const disp = sols.filter(s => s.estado === 'publicada').sort(ord);
    $('#loc-txt').textContent = `Huejutla de Reyes · ${disp.length} ${disp.length === 1 ? 'servicio disponible' : 'servicios disponibles'}`;
    const mias = sols.filter(s => s.moto === usuario.alias && s.estado !== 'publicada').sort(ord);
    $('#lista').innerHTML = grupo('Disponibles', disp, 'No hay servicios disponibles. Esta lista se actualiza sola.') + grupo('Mis servicios', mias, 'Aún no has aceptado servicios.');
  }
}

function acciones(s) {
  const a = [];
  if (usuario.rol === 'comercio') {
    if (!s.listoEn && ['publicada', 'aceptada'].includes(s.estado)) a.push(['listo', 'Pedido listo', 'dark']);
    if (s.estado === 'publicada') a.push(['cancelar', 'Cancelar']);
    if (['aceptada', 'recogida'].includes(s.estado)) a.push(['incidencia', 'Reportar incidencia']);
  } else {
    if (s.estado === 'publicada') a.push(['aceptar', 'Aceptar entrega', 'dark']);
    if (s.estado === 'aceptada' && s.moto === usuario.alias) a.push(['recoger', 'Marcar como recogido', 'dark']);
    if (s.estado === 'recogida' && s.moto === usuario.alias) a.push(['entregar', 'Marcar como entregado', 'dark']);
    if (['aceptada', 'recogida'].includes(s.estado) && s.moto === usuario.alias) a.push(['incidencia', 'Incidencia']);
  }
  return a;
}

async function ejecutar(acc, id, btn) {
  const now = new Date().toISOString(), yo = usuario.alias;
  const reglas = {
    aceptar: [{ estado: 'aceptada', moto: yo, aceptadoEn: now }, 'aceptada', s => s.estado !== 'publicada' ? 'Otro motomandado ya aceptó esta solicitud.' : null],
    listo: [{ listoEn: now }, 'listo', s => s.listoEn ? 'Ya estaba marcado como listo.' : null],
    recoger: [{ estado: 'recogida', recogidoEn: now }, 'recogida', s => s.estado !== 'aceptada' || s.moto !== yo ? 'Esta solicitud no está asignada a ti.' : null],
    entregar: [{ estado: 'entregada', entregadoEn: now }, 'entregada', s => s.estado !== 'recogida' ? 'Primero marca la solicitud como recogida.' : null],
    cancelar: [{ estado: 'cancelada', canceladoEn: now }, 'cancelada', s => s.estado !== 'publicada' ? 'Ya fue aceptada; repórtalo como incidencia.' : null],
  };
  const msgs = { aceptar: 'Entrega aceptada. Ve por el pedido.', listo: 'Avisamos al motomandado que el pedido está listo.', recoger: 'Marcado como recogido.', entregar: '¡Entrega completada!', cancelar: 'Entrega cancelada.', incidencia: 'Incidencia registrada.' };
  try {
    btn.disabled = true;
    if (acc === 'incidencia') {
      const nota = await dialogo({ titulo: 'Reportar incidencia', texto: 'Describe brevemente qué pasó. No escribas datos personales.', pedirTexto: true, ok: 'Guardar' });
      if (!nota) return;
      await store.cambiar(id, { incidencia: nota.slice(0, 120) }, 'incidencia', yo);
    } else {
      if (acc === 'cancelar' && !(await dialogo({ titulo: '¿Cancelar esta entrega?', texto: 'Los motomandados dejarán de verla. Queda guardada en el registro.', ok: 'Sí, cancelar' }))) return;
      const [cambios, evento, pre] = reglas[acc];
      await store.cambiar(id, cambios, evento, yo, pre);
    }
    toast(msgs[acc]);
  } catch (e) {
    toast(e.message || 'No se pudo guardar. Revisa tu conexión e inténtalo otra vez.', true);
  } finally { btn.disabled = false; }
}

function pintarRegistro() {
  const ult = [...evs].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 200);
  $('#ev').innerHTML = ult.length ? ult.map(e => `<tr><td>${fechaHora(e.ts)}</td><td>${esc(e.solicitud)}</td><td>${EVENTOS[e.evento] || esc(e.evento)}${e.demo ? ' · demo' : ''}</td><td>${esc(e.alias)}</td></tr>`).join('') : '<tr><td colspan="4" class="muted">Sin eventos todavía.</td></tr>';
}

function pintarSeguimiento(id) {
  const s = sols.find(x => x.id === id);
  const head = t => `<div class="screen-h"><h1>Seguimiento</h1><p>${t}</p></div>`;
  if (!s) { $('#seg').innerHTML = head(`Entrega #${esc(id)}`) + '<p class="muted">Buscando tu entrega… Si no aparece en unos segundos, revisa que el enlace esté completo.</p>'; return; }
  const [txt, cls] = CHIP[s.estado];
  const pasos = [['Solicitud creada', s.creado], ['Pedido listo para recoger', s.listoEn], ['Repartidor asignado', s.aceptadoEn], ['Pedido recogido · en camino', s.recogidoEn], ['Entregado', s.entregadoEn]];
  const ult = pasos.reduce((k, p, i) => p[1] ? i : k, -1);
  $('#seg').innerHTML = head(`Entrega #${esc(s.id)} · ${esc(s.zona)}${s.demo ? ' · DEMO' : ''}`) + `
    <div class="box estado">
      <div class="estado-top"><div><small>Estado actual</small><b>${txt}</b></div><span class="chip ${cls}">${txt}</span></div>
      ${s.moto ? `<div class="asignado"><span class="avatar">${ico('moto')}</span><div><small>Repartidor asignado</small><b>${esc(s.moto)}</b></div></div>` : ''}
    </div>
    <p class="prog-h">Progreso de la entrega</p>
    <ol class="pasos">${pasos.map(([t, v], i) => `<li class="${v ? 'hecho' : ''}${i === ult ? ' actual' : ''}"><span class="dot">${v ? ico('check') : i + 1}</span><span>${t}</span>${v ? `<time>${hora(v)}</time>` : '<span></span>'}</li>`).join('')}</ol>
    <p class="muted">Esta página se actualiza sola. Por privacidad no se muestran datos personales.</p>`;
}

// ---------- CSV ----------
function csv(nombre, filas) {
  if (!filas.length) return toast('No hay datos para exportar todavía.', true);
  const cols = Object.keys(filas[0]);
  const q = v => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const txt = '﻿' + [cols.join(','), ...filas.map(f => cols.map(c => q(f[c])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
  a.download = nombre; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const filaSol = s => ({ id: s.id, comercio: s.comercio, moto: s.moto || '', zona: s.zona, tarifa: s.tarifa, estado: s.estado, creado: s.creado, aceptado: s.aceptadoEn || '', listo: s.listoEn || '', recogido: s.recogidoEn || '', entregado: s.entregadoEn || '', cancelado: s.canceladoEn || '', min_asignacion: min(s.creado, s.aceptadoEn) ?? '', incidencia: s.incidencia || '', demo: s.demo ? 1 : 0, version: s.version });

// ---------- Eventos de la interfaz ----------
function validar(form, reglas) {
  let ok = true;
  for (const [campo, fn] of Object.entries(reglas)) {
    const el = form.elements[campo], msg = fn(el.value.trim());
    el.setAttribute('aria-invalid', !!msg); form.querySelector(`[data-err="${campo}"]`).textContent = msg || '';
    if (msg) { if (ok) el.focus(); ok = false; }
  }
  return ok;
}
const sinTel = v => /\d{7,}/.test(v.replace(/[\s-]/g, '')) ? 'No escribas teléfonos ni datos personales.' : null;

$('#f-entrada').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  if (!validar(f, { alias: v => v.length < 3 ? 'Escribe un alias de al menos 3 caracteres.' : sinTel(v) })) return;
  usuario = { rol: f.elements.rol.value, alias: f.elements.alias.value.trim().toUpperCase() };
  try { sessionStorage.setItem('motomandados_usuario', JSON.stringify(usuario)); } catch {}
  tab = 'trabajo'; vista(); scrollTo(0, 0);
});
$('#salir').addEventListener('click', () => { usuario = null; try { sessionStorage.removeItem('motomandados_usuario'); } catch {} vista(); });
document.querySelectorAll('.tabbar button').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; vista(); scrollTo(0, 0); }));

// Descripción del rol y abrir/cerrar el formulario de nueva entrega
document.querySelectorAll('input[name=rol]').forEach(r => r.addEventListener('change', () => { $('#rol-desc').textContent = r.value === 'moto' ? 'Ve los servicios disponibles, acéptalos y actualiza su estado.' : 'Publica entregas de tu negocio y sigue su avance.'; }));
$('#abrir-nueva').addEventListener('click', () => { formAbierto = true; vista(); $('#f-nueva').elements.zona.focus(); });
$('#cerrar-nueva').addEventListener('click', () => { formAbierto = false; vista(); });

// Tarifas rápidas
const fn = $('#f-nueva');
const marcarTarifa = () => fn.querySelectorAll('.quick button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === fn.elements.tarifa.value));
fn.querySelector('.quick').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; fn.elements.tarifa.value = b.dataset.t; marcarTarifa(); });
fn.elements.tarifa.addEventListener('input', marcarTarifa); marcarTarifa();

fn.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const ok = validar(f, {
    zona: v => v.length < 3 ? 'Indica la colonia o zona de entrega.' : sinTel(v),
    ref: v => v.length < 3 ? 'Agrega una referencia para identificar el pedido.' : sinTel(v),
    tarifa: v => { const n = Number(v); return !Number.isInteger(n) || n < 20 || n > 300 ? 'La tarifa debe ser un número entero entre 20 y 300.' : null; },
  });
  if (!ok) return;
  const now = new Date().toISOString();
  const s = { id: nuevoId(), comercio: usuario.alias, zona: f.elements.zona.value.trim(), ref: f.elements.ref.value.trim(), tarifa: Number(f.elements.tarifa.value), estado: 'publicada', creado: now, listoEn: f.elements.listo.value === 'si' ? now : null, demo: esDemo(usuario.alias), version: VERSION };
  const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
  try { await store.crear(s); f.reset(); f.elements.tarifa.value = 40; marcarTarifa(); toast('Entrega publicada. Los repartidores ya la ven.'); }
  catch (err) { toast('No se pudo publicar: ' + err.message, true); }
  finally { btn.disabled = false; }
});

$('#lista').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.copiar) { navigator.clipboard?.writeText(b.dataset.copiar).then(() => toast('Enlace copiado'), () => toast(b.dataset.copiar)); return; }
  if (b.dataset.acc) ejecutar(b.dataset.acc, b.dataset.id, b);
});
$('#csv-sol').addEventListener('click', () => csv(`solicitudes_${new Date().toISOString().slice(0, 10)}.csv`, sols.map(filaSol)));
$('#csv-ev').addEventListener('click', () => csv(`eventos_${new Date().toISOString().slice(0, 10)}.csv`, evs));

// ---------- Arranque ----------
(async () => {
  $('#ver').textContent = 'PMV ' + VERSION;
  document.querySelectorAll('.ver-n').forEach(el => el.textContent = VERSION.slice(1));
  try {
    store = CONFIG && CONFIG.apiKey ? await new FirebaseStore().init(CONFIG) : new LocalStore();
  } catch (e) {
    store = new LocalStore(); toast('No se pudo conectar con la base de datos; se usa el modo local.', true);
  }
  const m = $('#modo');
  if (store.modo === 'local') { m.className = 'modo local'; m.textContent = 'Modo local: los datos solo se guardan en este navegador'; }
  else { m.className = 'modo'; m.textContent = 'En línea · los cambios se ven en todos los teléfonos'; }
  store.subscribe((s, e) => { sols = s; evs = e; vista(); });
  vista();
  setInterval(() => { if (usuario && tab === 'trabajo' && !document.querySelector('dialog[open]')) pintarLista(); }, 30000);
})();
