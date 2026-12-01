// PMV de coordinación de motomandados (Integradora, Grupo A, Bina 04).
// Recorrido central: comercio publica → motomandado acepta → pedido listo → recogido → entregado.
// Persistencia: Firebase Firestore si config.js trae credenciales; si no, modo local (localStorage) solo para pruebas.
import { CONFIG } from './config.js';

const VERSION = 'v1.0';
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
let store, usuario = null, sols = [], evs = [], tab = 'trabajo';
try { usuario = JSON.parse(sessionStorage.getItem('motomandados_usuario')); } catch { usuario = null; }

function toast(t, bad = false) {
  const el = $('#toast'); el.textContent = t; el.className = 'toast' + (bad ? ' bad' : ''); el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, bad ? 6000 : 3000);
}
const hora = iso => iso ? new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : '';
const fechaHora = iso => new Date(iso).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const min = (a, b) => (a && b) ? Math.round((new Date(b) - new Date(a)) / 6000) / 10 : null;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const esDemo = a => /^DEMO/i.test(a);

function vista() {
  const seg = new URLSearchParams(location.search).get('s');
  $('#v-seg').hidden = !seg; $('#v-entrada').hidden = !!seg || !!usuario; $('#v-app').hidden = !!seg || !usuario;
  if (seg) return pintarSeguimiento(seg);
  if (!usuario) return;
  $('#quien').textContent = usuario.alias;
  $('#rol-txt').textContent = usuario.rol === 'comercio' ? '· Comercio' : '· Motomandado';
  $('#f-nueva').hidden = usuario.rol !== 'comercio';
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab));
  $('#t-trabajo').hidden = tab !== 'trabajo'; $('#t-registro').hidden = tab !== 'registro';
  pintarLista(); pintarRegistro();
}

function visibles() {
  const ord = (a, b) => b.creado.localeCompare(a.creado);
  if (usuario.rol === 'comercio') return sols.filter(s => s.comercio === usuario.alias).sort(ord);
  // Motomandado: solicitudes libres + las suyas en curso o recientes
  return sols.filter(s => s.estado === 'publicada' || s.moto === usuario.alias).sort(ord);
}

function pintarLista() {
  const l = visibles();
  $('#lista-t').textContent = usuario.rol === 'comercio' ? 'Mis solicitudes' : 'Disponibles y mías';
  $('#lista-n').textContent = l.length ? `${l.length} en total` : '';
  if (!l.length) { $('#lista').innerHTML = `<div class="vacio">${usuario.rol === 'comercio' ? 'Aún no has publicado solicitudes.' : 'No hay solicitudes disponibles por ahora. Esta lista se actualiza sola.'}</div>`; return; }
  $('#lista').innerHTML = l.map(s => {
    const acc = acciones(s).map(([k, t, cls]) => `<button class="btn sm ${cls || ''}" data-acc="${k}" data-id="${s.id}">${t}</button>`).join('');
    const link = `${location.origin}${location.pathname}?s=${s.id}`;
    return `<article class="sol">
      <div class="row"><b>${esc(s.zona)}</b><span>${s.demo ? '<span class="chip demo">DEMO</span> ' : ''}<span class="chip ${s.estado}">${ESTADOS[s.estado]}</span></span></div>
      <div class="meta">${esc(s.ref)} · Tarifa $${s.tarifa} · ${esc(s.comercio)}${s.moto ? ' → ' + esc(s.moto) : ''}</div>
      ${s.estado !== 'entregada' && s.estado !== 'cancelada' ? `<div class="${s.listoEn ? 'listo' : 'nolisto'}">${s.listoEn ? 'Pedido listo para recoger' : 'El pedido todavía no está listo'}</div>` : ''}
      <div class="tl"><span>Creada ${hora(s.creado)}</span>${s.aceptadoEn ? `<span>Aceptada ${hora(s.aceptadoEn)} (${min(s.creado, s.aceptadoEn)} min)</span>` : ''}${s.recogidoEn ? `<span>Recogida ${hora(s.recogidoEn)}</span>` : ''}${s.entregadoEn ? `<span>Entregada ${hora(s.entregadoEn)}</span>` : ''}</div>
      ${acc ? `<div class="acc">${acc}</div>` : ''}
      ${usuario.rol === 'comercio' && s.estado !== 'cancelada' ? `<div class="meta">Seguimiento para el cliente: <a href="${link}" target="_blank" rel="noopener">${s.id}</a> <button class="btn ghost sm" data-copiar="${link}">Copiar enlace</button></div>` : ''}
    </article>`;
  }).join('');
}

function acciones(s) {
  const a = [];
  if (usuario.rol === 'comercio') {
    if (!s.listoEn && ['publicada', 'aceptada'].includes(s.estado)) a.push(['listo', 'Pedido listo', 'accent']);
    if (s.estado === 'publicada') a.push(['cancelar', 'Cancelar']);
    if (['aceptada', 'recogida'].includes(s.estado)) a.push(['incidencia', 'Reportar incidencia']);
  } else {
    if (s.estado === 'publicada') a.push(['aceptar', 'Aceptar entrega', 'primary']);
    if (s.estado === 'aceptada' && s.moto === usuario.alias) a.push(['recoger', 'Recogido']);
    if (s.estado === 'recogida' && s.moto === usuario.alias) a.push(['entregar', 'Entregado', 'primary']);
    if (['aceptada', 'recogida'].includes(s.estado) && s.moto === usuario.alias) a.push(['incidencia', 'Reportar incidencia']);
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
  try {
    btn.disabled = true;
    if (acc === 'incidencia') {
      const nota = prompt('Describe brevemente la incidencia (sin datos personales):');
      if (!nota || !nota.trim()) return;
      await store.cambiar(id, { incidencia: nota.trim().slice(0, 120) }, 'incidencia', yo);
    } else {
      if (acc === 'cancelar' && !confirm('¿Cancelar esta solicitud?')) return;
      const [cambios, evento, pre] = reglas[acc];
      await store.cambiar(id, cambios, evento, yo, pre);
    }
    toast('Listo: ' + (EVENTOS[{ aceptar: 'aceptada', recoger: 'recogida', entregar: 'entregada', cancelar: 'cancelada' }[acc] || acc]));
  } catch (e) {
    toast(e.message || 'No se pudo guardar. Revisa tu conexión e inténtalo otra vez.', true);
  } finally { btn.disabled = false; }
}

function pintarRegistro() {
  const ult = [...evs].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 200);
  $('#ev').innerHTML = ult.length ? ult.map(e => `<tr><td>${fechaHora(e.ts)}</td><td>${esc(e.solicitud)}</td><td>${EVENTOS[e.evento] || esc(e.evento)}${e.demo ? ' (demo)' : ''}</td><td>${esc(e.alias)}</td></tr>`).join('') : '<tr><td colspan="4" class="meta">Sin eventos todavía.</td></tr>';
}

function pintarSeguimiento(id) {
  const s = sols.find(x => x.id === id);
  if (!s) { $('#seg').innerHTML = `<p class="meta">Buscando la solicitud <b>${esc(id)}</b>… Si no aparece, revisa que el enlace esté completo.</p>`; return; }
  const pasos = [['Solicitud recibida', s.creado], ['Motomandado asignado', s.aceptadoEn], ['Pedido recogido', s.recogidoEn], ['Entregado', s.entregadoEn]];
  $('#seg').innerHTML = `<p class="meta">Solicitud ${esc(s.id)} · ${esc(s.zona)}${s.demo ? ' · DEMO' : ''}</p>
    ${s.estado === 'cancelada' ? '<p class="chip cancelada">Solicitud cancelada por el comercio</p>' : ''}
    <ol class="pasos">${pasos.map(([t, v]) => `<li class="${v ? 'hecho' : ''}">${t}${v ? ' · ' + hora(v) : ''}</li>`).join('')}</ol>
    <p class="meta">Esta página se actualiza sola. No muestra datos personales.</p>`;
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
  tab = 'trabajo'; vista();
});
$('#salir').addEventListener('click', () => { usuario = null; try { sessionStorage.removeItem('motomandados_usuario'); } catch {} vista(); });
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; vista(); }));

$('#f-nueva').addEventListener('submit', async e => {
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
  const btn = f.querySelector('button'); btn.disabled = true;
  try { await store.crear(s); f.reset(); f.elements.tarifa.value = 40; toast('Solicitud publicada. Los motomandados ya la ven.'); }
  catch (err) { toast('No se pudo publicar: ' + err.message, true); }
  finally { btn.disabled = false; }
});

$('#lista').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.copiar) { navigator.clipboard?.writeText(b.dataset.copiar).then(() => toast('Enlace copiado'), () => toast(b.dataset.copiar)); return; }
  ejecutar(b.dataset.acc, b.dataset.id, b);
});
$('#csv-sol').addEventListener('click', () => csv(`solicitudes_${new Date().toISOString().slice(0, 10)}.csv`, sols.map(filaSol)));
$('#csv-ev').addEventListener('click', () => csv(`eventos_${new Date().toISOString().slice(0, 10)}.csv`, evs));

// ---------- Arranque ----------
(async () => {
  $('#ver').textContent = 'PMV ' + VERSION;
  try {
    store = CONFIG && CONFIG.apiKey ? await new FirebaseStore().init(CONFIG) : new LocalStore();
  } catch (e) {
    store = new LocalStore(); toast('No se pudo conectar con la base de datos; se usa el modo local.', true);
  }
  const m = $('#modo');
  if (store.modo === 'local') { m.className = 'modo local'; m.textContent = 'Modo local: los datos se guardan solo en este navegador. Úsalo para ensayar en dos pestañas.'; }
  else { m.className = 'modo'; m.textContent = 'Conectado: los datos se comparten entre todos los teléfonos en tiempo real.'; }
  store.subscribe((s, e) => { sols = s; evs = e; vista(); });
  vista();
})();
