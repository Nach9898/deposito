// Depósito Emcala: el técnico releva equipos (fotos + activo o serie), ve lo que hay en sistema y pide pases a buen estado.
'use strict';
const SERVIDOR = 'https://script.google.com/macros/s/AKfycbyD7hh-HoQ9Pez3w5Mt0tdvRz-OvtKbJkUzjeAwEsvok2-BdFkjqVr0Fl1MQIWABdUo/exec'; // dirección del servidor (Google Apps Script): se completa al publicar
const VERSION = '1'; // cambiarla en cada publicación, acá y en index.html
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const normal = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const fecha = (iso) => iso ? new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '';
const fechaHora = (iso) => iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

// ---------- Claves de comparación (iguales en servidor.gs) ----------
function claveActivo(a) {
  const s = String(a ?? '').toUpperCase().replace(/\s+/g, '');
  return !s || /^(\d)\1-\1{6}-\1{2}$/.test(s) ? '' : s;
}
function claveSerie(x) {
  let s = String(x ?? '').toUpperCase().replace(/_X0002_/g, '').replace(/\s+/g, '');
  s = s.replace(/-20\d\d$/, '').replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');
  return s.length >= 4 && !/^(\d)\1+$/.test(s) ? s : '';
}

// ---------- Guardado en el navegador ----------
const local = {
  get: (k) => { try { return localStorage.getItem('deposito.' + k); } catch { return null; } },
  set: (k, v) => { try { v === null ? localStorage.removeItem('deposito.' + k) : localStorage.setItem('deposito.' + k, v); } catch { /* modo privado */ } }
};

// ---------- Servidor ----------
async function pedir(a, datos) {
  const cuerpo = JSON.stringify({ a, s: local.get('sesion'), ...datos });
  let t;
  try {
    t = window.PUENTE_PRUEBA ? await window.PUENTE_PRUEBA(cuerpo) : await (await fetch(SERVIDOR, { method: 'POST', body: cuerpo })).text();
    t = JSON.parse(t);
  } catch { throw new Error('No hay conexión con el servidor. Probá de nuevo.'); }
  if (t.error === 'sesion') { local.set('sesion', null); mostrarIngreso('La sesión venció. Entrá de nuevo.'); throw new Error(''); }
  if (t.error === 'ocupado') throw new Error('El servidor está ocupado. Probá en unos segundos.');
  if (t.error === 'permiso') throw new Error('Tu usuario no puede hacer eso.');
  if (t.error === 'falla') throw new Error('Falló el servidor: ' + (t.texto || '') + '. Avisale a Nacho.');
  return t;
}

let yo = null, vista = 'cargar', invitacion = '';
let indice = new Map(); // clave → [{ dep, f }] de los depósitos
let F = { dep: 'todos', q: '', rel: 'todos', cq: '', cf: 'todas' };
let edit = null; // carga que se está editando
let fotosNuevas = []; // dataURL
let fotosQuedan = []; // ids de fotos guardadas que siguen
const fotosCache = new Map();

// ---------- Ingreso ----------
function mostrarIngreso(mensaje, crear) {
  $('espera').hidden = $('app').hidden = true; $('ingreso').hidden = false;
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  invitacion = crear ? crear.inv : '';
  $('ing-ayuda').textContent = crear ? 'Hola ' + crear.nom + '. Tu usuario es «' + crear.u + '». Creá tu contraseña, de 8 caracteres o más.' : '';
  $('ing-usuario').hidden = !!crear; $('ing-repetir').hidden = !crear;
  if (crear) $('u').value = crear.u;
  $('p1').autocomplete = crear ? 'new-password' : 'current-password';
  $('ing-boton').textContent = crear ? 'Crear contraseña y entrar' : 'Entrar';
  $('ing-error').textContent = mensaje || '';
  $(crear ? 'p1' : 'u').focus();
}
$('ver-clave').onchange = (e) => { $('p1').type = $('p2').type = e.target.checked ? 'text' : 'password'; };
$('ingreso').onsubmit = async (e) => {
  e.preventDefault();
  const p = $('p1').value, err = (t) => { $('ing-error').textContent = t; };
  if (invitacion && p.length < 8) return err('La contraseña tiene que tener 8 caracteres o más.');
  if (invitacion && p !== $('p2').value) return err('Las dos contraseñas no son iguales.');
  if (!invitacion && (!$('u').value.trim() || !p)) return err('Escribí tu usuario y tu contraseña.');
  err(''); $('ing-boton').disabled = true;
  try {
    const r = await pedir(invitacion ? 'crear' : 'entrar', invitacion ? { inv: invitacion, p } : { u: $('u').value, p });
    if (!r.ok) return err({ datos: 'El usuario o la contraseña no son correctos.', espera: 'Hubo varios intentos fallidos. Probá de nuevo en 15 minutos.', ya: 'Ese link ya se usó. Entrá con tu usuario y contraseña.' }[r.error] || 'No se pudo entrar. Pedile un link nuevo a Nacho.');
    local.set('sesion', r.s); history.replaceState(null, '', location.pathname + location.search);
    $('p1').value = $('p2').value = '';
    arrancar(r);
  } catch (x) { if (x.message) err(x.message); } finally { $('ing-boton').disabled = false; }
};

async function inicio() {
  const h = location.hash.slice(1);
  if (/^[a-z]+-[0-9a-f]{16}$/.test(h)) {
    try {
      const r = await pedir('crear', { inv: h });
      if (r.ok) return mostrarIngreso('', { ...r, inv: h });
      history.replaceState(null, '', location.pathname);
      return mostrarIngreso(r.error === 'ya' ? 'Ese link ya se usó. Entrá con tu usuario y contraseña.' : 'El link no es válido. Pedile uno nuevo a Nacho.');
    } catch (x) { return mostrarIngreso(x.message); }
  }
  if (!local.get('sesion')) return mostrarIngreso('');
  try { const r = await pedir('ver'); if (r.ok) arrancar(r); } catch (x) { if (x.message) { $('espera').textContent = x.message; } }
}

function arrancar(r) {
  yo = r; INST = null; instIdx = new Map(); restoIdx = new Map(); traerInstalados();
  document.body.classList.toggle('admin', yo.rol === 'admin');
  document.body.classList.toggle('gestion', yo.rol === 'admin' || yo.rol === 'sistema');
  document.body.classList.toggle('con-registro', !!yo.registro);
  document.body.classList.toggle('registro-propio', yo.registro === 'propio');
  const pest = document.querySelector('[data-vista="registro"]'); if (pest) pest.textContent = yo.registro === 'propio' ? 'Mi registro' : 'Registro';
  $('r-nota').textContent = yo.registro === 'propio' ? 'Todo lo que hiciste en la app, del más nuevo al más viejo. No se puede borrar.' : 'Todos los cambios que se hacen en la app, del más nuevo al más viejo. No se puede borrar.';
  document.body.classList.toggle('liquida', yo.rol === 'liquida');
  document.body.classList.toggle('cc-cargar', !!(yo.cc && yo.cc.cargar));
  yo.contras = yo.contras || [];
  if (!yo.registro && vista === 'registro') vista = 'cargar';
  if (yo.rol === 'liquida' && ['cargar', 'depositos', 'cargas'].includes(vista)) vista = 'contras';
  if (yo.rol === 'admin' && CC.f === 'toca') CC.f = 'todas';
  $('espera').hidden = $('ingreso').hidden = true; $('app').hidden = false;
  armarIndice();
  armarEstados();
  limpiarForm();
  ir(vista);
}
const nombreDe = (u) => (yo.quien && yo.quien[u]) || u || '';
// Cada 90 segundos (y al volver a la app) trae lo que marcaron o cargaron los demás. No toca lo que se está escribiendo.
let refrescando = false;
async function refrescar() {
  if (refrescando || !yo || $('app').hidden || document.hidden) return;
  if (document.querySelector('dialog[open]')) return;
  refrescando = true;
  try { const r = await pedir('ver'); if (r.ok) actualizar(r); } catch { } finally { refrescando = false; }
}
setInterval(refrescar, 90000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refrescar(); });
function actualizar(r) { if ('inst' in r) { yo.inst = r.inst; traerInstalados(); } if (r.contras) yo.contras = r.contras; if (r.censo) yo.censo = r.censo; if (r.cargas) yo.cargas = r.cargas; if (r.depositos) yo.depositos = r.depositos; armarIndice(); pintar(); }

// ---------- Todos los equipos (activos fijos de Chess) ----------
// Lo sube Nacho. Cristian lo usa al cargar comodatos y contracomodatos: buscando por activo, serie o cliente le trae el equipo.
// Se pide aparte (pesa) y solo cuando cambia: yo.inst trae la fecha de subida. Filas: [activo, serie, desc, cliente, razón, colocado, estado].
// Estado: I instalado, S en stock, B de baja. instIdx tiene solo los instalados y restoIdx los demás.
let INST = null, instIdx = new Map(), restoIdx = new Map(), instPidiendo = null;
const esInst = (f) => (f[6] || 'I') === 'I';
const cliCod = (x) => { let d = String(x ?? '').trim(); if (!/^\d+$/.test(d)) return ''; if (d.length >= 11) d = d.slice(-6); return d.replace(/^0+/, ''); };
async function traerInstalados() {
  if (!yo || !yo.inst) { INST = null; instIdx = new Map(); restoIdx = new Map(); return; }
  if (INST && INST.subido === yo.inst.subido) return;
  if (instPidiendo) return instPidiendo;
  instPidiendo = (async () => {
    try {
      const r = await pedir('instalados');
      if (r.ok && r.instalados) {
        INST = r.instalados; instIdx = new Map(); restoIdx = new Map();
        const poner = (l, c, f) => { if (!c) return; const m = esInst(f) ? instIdx : restoIdx, k = l + c; if (!m.has(k)) m.set(k, []); m.get(k).push(f); };
        for (const f of INST.filas || []) { poner('A', claveActivo(f[0]), f); poner('S', claveSerie(f[1]), f); poner('C', cliCod(f[3]), f); }
        if (vista === 'depositos') pintarDepositos();
        if (vista === 'cargar') chequear();
        if (!$('cc-form').hidden) { ccChequear(); ccCliente(); }
      }
    } catch { } finally { instPidiendo = null; }
  })();
  return instPidiendo;
}
// Equipos con ese activo o esa serie, sin repetir: instDe, los instalados; restoDe, los que están en stock o de baja.
function porClave(idx, activo, serie) {
  const a = claveActivo(activo), s = claveSerie(serie), o = [];
  for (const f of [...(a ? idx.get('A' + a) || [] : []), ...(s ? idx.get('S' + s) || [] : [])]) if (!o.includes(f)) o.push(f);
  return o;
}
const instDe = (activo, serie) => porClave(instIdx, activo, serie), restoDe = (activo, serie) => porClave(restoIdx, activo, serie);
// Dónde figura en el archivo de todos los equipos.
const lugarTxt = (f) => esInst(f) ? 'Instalado en el cliente ' + cliTxt(f) + colocado(f[5]) : f[6] === 'B' ? 'De baja' : 'En stock, pero no figura en los 3 depósitos cargados';
const lugarChip = (f) => esInst(f) ? '<span class="chip azul">Instalado</span>' : f[6] === 'B' ? '<span class="chip gris">De baja</span>' : '<span class="chip amarillo">En stock, sin depósito</span>';
// Los que no están en los depósitos cargados: es lo que suma el archivo de todos los equipos. Se calcula una vez por carga.
let fuera = { inst: null, deps: null, filas: [] };
function fueraDeDeposito() {
  if (!INST) return [];
  if (fuera.inst === INST && fuera.deps === yo.depositos) return fuera.filas;
  // Por serie completa o, si el listado se subió cuando la serie larga perdía dígitos, por activo y serie recortada.
  const k1 = (f) => normal(f[2]) + '|' + claveSerie(f[1]), k2 = (f) => /^\d+$/.test(f[1]) ? normal(f[2]) + '|' + f[0] + '|' + Number(f[1]).toPrecision(6) : k1(f);
  const en = new Set(Object.keys(yo.nombres).flatMap((d) => filasDe(d).flatMap((f) => [k1(f), k2(f)])));
  fuera = { inst: INST, deps: yo.depositos, filas: (INST.filas || []).filter((f) => f[6] !== 'S' || !(en.has(k1(f)) || en.has(k2(f)))) };
  return fuera.filas;
}
const instFecha = () => INST && INST.fecha ? fecha(INST.fecha + 'T12:00') + '/' + INST.fecha.slice(0, 4) : '';
const colocado = (d) => d ? ' · colocado el ' + d.split('-').reverse().join('/') : '';
const cliTxt = (f) => f[3] + (f[4] ? ' ' + f[4] : '');

// ---------- Índice de los depósitos ----------
function armarIndice() {
  indice = new Map();
  const poner = (k, x) => { if (!k) return; if (!indice.has(k)) indice.set(k, []); indice.get(k).push(x); };
  for (const dep of Object.keys(yo.nombres)) {
    for (const f of (yo.depositos[dep] || {}).filas || []) { const x = { dep, f }; poner('A' + claveActivo(f[0]), claveActivo(f[0]) && x); poner('S' + claveSerie(f[1]), claveSerie(f[1]) && x); }
  }
}
// Lo que hay en sistema para un activo y una serie: lista sin repetir de { dep, f, por }.
function enSistema(activo, serie) {
  const vistos = new Set(), o = [];
  const sumar = (k, por) => { for (const x of indice.get(k) || []) { if (!x) continue; const id = x.dep + '|' + x.f.join('|'); if (vistos.has(id)) { o.find((y) => y.id === id).por.add(por); continue; } vistos.add(id); o.push({ id, dep: x.dep, f: x.f, por: new Set([por]) }); } };
  const a = claveActivo(activo), s = claveSerie(serie);
  if (a) sumar('A' + a, 'activo');
  if (s) sumar('S' + s, 'serie');
  return o;
}
const vivas = () => yo.cargas.filter((c) => !c.anulada);
// Claves del equipo: lo que se escribió más el activo y la serie que Chess le asocia (así se reconoce si una carga fue por activo y otra por serie).
function claves(activo, serie) {
  const A = new Set([claveActivo(activo)]), S = new Set([claveSerie(serie)]);
  for (const x of enSistema(activo, serie)) { A.add(claveActivo(x.f[0])); S.add(claveSerie(x.f[1])); }
  A.delete(''); S.delete('');
  return { A, S };
}
function cargasDe(activo, serie, salvo) {
  const k = claves(activo, serie);
  if (!k.A.size && !k.S.size) return [];
  return vivas().filter((c) => c.id !== salvo && (k.A.has(claveActivo(c.activo)) || k.S.has(claveSerie(c.serie))));
}

// ---------- Navegación ----------
function ir(v) {
  vista = v;
  document.querySelectorAll('[data-vista]').forEach((b) => b.setAttribute('aria-current', b.dataset.vista === v ? 'page' : 'false'));
  for (const s of ['cargar', 'depositos', 'cargas', 'contras', 'registro']) $('v-' + s).hidden = s !== v;
  pintar();
  if (v === 'registro') traerRegistro();
  window.scrollTo(0, 0);
}
document.querySelectorAll('[data-vista]').forEach((b) => { b.onclick = () => ir(b.dataset.vista); });
function pintar() {
  const pedidos = vivas().filter((c) => c.pase && c.pase.estado === 'Pedido').length;
  $('n-pases').hidden = !pedidos; $('n-pases').textContent = pedidos;
  if (vista === 'cargar') chequear();
  if (vista === 'depositos') pintarDepositos();
  if (vista === 'cargas') pintarCargas();
  const toca = (yo.contras || []).filter(meToca).length;
  $('n-cc').hidden = !toca; $('n-cc').textContent = toca;
  if (vista === 'contras') pintarContras();
}

// ---------- Formulario ----------
function armarEstados() {
  $('f-estados').innerHTML = yo.estados.map((e, i) => '<label class="opcion"><input type="radio" name="estado" value="' + esc(e) + '"' + (i === 0 ? '' : '') + '> ' + esc(e) + '</label>').join('');
  $('f-estados').onchange = paseVisible;
}
function estadoElegido() { const x = document.querySelector('input[name=estado]:checked'); return x ? x.value : ''; }
function paseVisible() { $('f-pase-caja').hidden = estadoElegido() !== 'Apto para usar'; }
function limpiarForm(pre) {
  edit = null; fotosNuevas = []; fotosQuedan = [];
  $('f-titulo').textContent = 'Cargar equipo';
  for (const k of ['activo', 'serie', 'desc', 'marca', 'nota']) $('f-' + k).value = (pre && pre[k]) || '';
  document.querySelectorAll('input[name=estado]').forEach((x) => { x.checked = false; });
  $('f-pase').checked = !!(pre && pre.dep === 'mal');
  $('f-error').textContent = '';
  $('form').dataset.dep = (pre && pre.dep) || '';
  $('form').dataset.clave = (pre && pre.clave) || '';
  paseVisible(); pintarFotos(); chequear();
  formInicial = fotoForm();
}
// Para no perder lo escrito: compara el formulario con cómo estaba al abrirlo y, si cambió, pregunta antes de pisarlo.
let formInicial = '';
const fotoForm = () => JSON.stringify([['activo', 'serie', 'desc', 'marca', 'nota'].map((k) => $('f-' + k).value.trim()), estadoElegido(), $('f-pase').checked, fotosQuedan, fotosNuevas.length]);
function siSePuede(hacer) {
  if (fotoForm() === formInicial) return hacer();
  const n = fotosNuevas.length, que = $('f-desc').value.trim() || $('f-activo').value.trim() || $('f-serie').value.trim() || 'un equipo';
  confirmar('Tenés una carga sin guardar', '<p><strong>' + esc(que) + '</strong>' + (n ? ', con ' + cuantas(n, 'foto nueva', 'fotos nuevas') : '') + '. Si seguís, se pierde lo que cargaste.</p>', 'Descartar', hacer, 'Volver a esa carga', () => ir('cargar'));
}
function abrirCarga(c) { siSePuede(() => abrirCargaYa(c)); }
function abrirCargaYa(c) {
  limpiarForm();
  edit = c; fotosQuedan = (c.fotos || []).slice();
  $('f-titulo').textContent = 'Editar carga del ' + fecha(c.alta);
  for (const k of ['activo', 'serie', 'desc', 'marca', 'nota']) $('f-' + k).value = c[k] || '';
  document.querySelectorAll('input[name=estado]').forEach((x) => { x.checked = x.value === c.estado; });
  $('f-pase').checked = !!c.pase;
  $('form').dataset.dep = c.deposito || '';
  paseVisible(); pintarFotos(); ir('cargar');
  formInicial = fotoForm();
}
$('f-limpiar').onclick = () => siSePuede(() => limpiarForm());

let tChequeo = 0;
for (const k of ['activo', 'serie']) $('f-' + k).addEventListener('input', () => { clearTimeout(tChequeo); tChequeo = setTimeout(chequear, 250); });

// Avisa en vivo si el equipo ya está cargado o si existe en algún depósito de Chess.
function chequear() {
  const activo = $('f-activo').value, serie = $('f-serie').value, caja = $('f-chequeo');
  const a = claveActivo(activo), s = claveSerie(serie);
  if (!a && !s) {
    caja.className = 'chequeo';
    caja.innerHTML = activo.trim() && !a ? '<p>Ese activo es genérico de Chess (no identifica al equipo). Cargá también la serie de la chapa.</p>' : '';
    return;
  }
  const otras = cargasDe(activo, serie, edit && edit.id), sis = enSistema(activo, serie);
  let h = '';
  if (otras.length) {
    h += otras.map((c) => '<div class="alerta">⚠ <strong>Ya está cargado</strong> el ' + esc(fechaHora(c.alta)) + ' por ' + esc(yo.quien[c.por] || c.por) + ': ' + esc(c.desc || '') + ' · ' + esc(c.estado) +
      (c.pase ? ' · pase ' + esc(c.pase.estado.toLowerCase()) : '') + ' <button type="button" class="sec" data-abrir="' + esc(c.id) + '">Abrir esa carga</button></div>').join('');
  }
  if (sis.length) {
    h += '<div class="ok"><strong>En sistema (Chess):</strong><ul>' + sis.map((x) => '<li><span class="chip dep-' + x.dep + '">' + esc(yo.nombres[x.dep]) + '</span> ' + esc(x.f[2]) +
      ' · activo ' + esc(x.f[0] || '—') + ' · serie ' + esc(x.f[1] || '—') + ' <em>(coincide por ' + [...x.por].join(' y ') + ')</em></li>').join('') + '</ul></div>';
    const deps = new Set(sis.map((x) => x.dep));
    if (deps.size > 1 || sis.length > 1) h += '<div class="alerta">⚠ Aparece más de una vez en sistema: avisale a Nacho.</div>';
    const x = sis[0];
    if (!$('f-desc').value) $('f-desc').value = x.f[2];
    if (!$('f-marca').value) $('f-marca').value = x.f[3];
    if (!edit && !$('form').dataset.dep) { $('form').dataset.dep = x.dep; if (x.dep === 'mal') $('f-pase').checked = true; }
    if (a && s && !sis.some((y) => y.por.size === 2) && sis.some((y) => y.por.has('activo')) ) h += '<div class="alerta">⚠ El activo coincide pero la serie no: revisá la chapa.</div>';
  } else {
    const otros = [...instDe(activo, serie), ...restoDe(activo, serie)];
    if (otros.length) {
      h += '<div class="alerta"><strong>No está en ningún depósito de Chess, pero figura en:</strong><ul>' + otros.slice(0, 8).map((f) => '<li>' + lugarChip(f) + ' ' + esc(f[2]) + ' · activo ' + esc(f[0] || '—') + ' · serie ' + esc(f[1] || '—') + (esInst(f) ? ' · cliente ' + esc(cliTxt(f)) + esc(colocado(f[5])) : '') + '</li>').join('') + '</ul></div>';
      if (!$('f-desc').value) $('f-desc').value = otros[0][2];
    } else h += '<div class="info">No está en ningún depósito cargado (' + esc(fechasDep()) + ')' + (INST ? ' ni en el archivo de todos los equipos (al ' + esc(instFecha()) + '). Puede ser un equipo sin alta o con otro número en Chess.' : '. Puede ser un equipo sin alta, instalado en un cliente o con otro número en Chess.') + '</div>';
  }
  caja.className = 'chequeo'; caja.innerHTML = h;
  caja.querySelectorAll('[data-abrir]').forEach((b) => { b.onclick = () => abrirCarga(yo.cargas.find((c) => c.id === b.dataset.abrir)); });
}
const fechasDep = () => Object.keys(yo.nombres).map((d) => yo.nombres[d] + ' ' + (yo.depositos[d] ? fecha(yo.depositos[d].fecha + 'T12:00') : 'sin cargar')).join(', ');

// Fotos: se achican en el teléfono antes de subirlas (lado mayor 1280 px).
$('f-archivo').onchange = async (e) => {
  const lugar = yo.maxFotos - fotosQuedan.length - fotosNuevas.length;
  const files = [...e.target.files].slice(0, Math.max(0, lugar));
  e.target.value = '';
  if (!files.length) return aviso('Ya tiene ' + yo.maxFotos + ' fotos. Sacá una para sumar otra.');
  for (const f of files) {
    try { fotosNuevas.push(await achicar(f)); } catch { aviso('No se pudo leer una de las fotos.'); }
  }
  pintarFotos();
};
async function achicar(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.72);
}
function pintarFotos() {
  const caja = $('f-fotos');
  caja.innerHTML = fotosQuedan.map((id) => '<figure><img data-foto="' + esc(id) + '" alt="Foto guardada"><button type="button" class="quitar" data-quitar-id="' + esc(id) + '" aria-label="Sacar foto">×</button></figure>').join('') +
    fotosNuevas.map((u, i) => '<figure><img src="' + u + '" alt="Foto nueva"><button type="button" class="quitar" data-quitar="' + i + '" aria-label="Sacar foto">×</button></figure>').join('');
  caja.querySelectorAll('[data-quitar]').forEach((b) => { b.onclick = () => { fotosNuevas.splice(+b.dataset.quitar, 1); pintarFotos(); }; });
  caja.querySelectorAll('[data-quitar-id]').forEach((b) => { b.onclick = () => { fotosQuedan = fotosQuedan.filter((x) => x !== b.dataset.quitarId); pintarFotos(); }; });
  $('f-mas').hidden = fotosQuedan.length + fotosNuevas.length >= yo.maxFotos;
  cargarFotos(caja);
}

$('form').onsubmit = async (e) => {
  e.preventDefault();
  await guardar(false);
};
async function guardar(igual) {
  const err = (t) => { $('f-error').textContent = t; };
  const d = { id: edit ? edit.id : '', activo: $('f-activo').value.trim(), serie: $('f-serie').value.trim(), desc: $('f-desc').value.trim(), marca: $('f-marca').value.trim(),
    estado: estadoElegido(), nota: $('f-nota').value.trim(), pase: !$('f-pase-caja').hidden && $('f-pase').checked, deposito: $('form').dataset.dep || '', clave: $('form').dataset.clave || '', quedan: fotosQuedan };
  if (!claveActivo(d.activo) && !claveSerie(d.serie)) return err('Cargá el número de activo o el número de serie.');
  if (!fotosQuedan.length && !fotosNuevas.length) return err('Sacale al menos una foto al equipo.');
  if (!d.estado) return err('Elegí el estado del equipo.');
  err(''); $('f-guardar').disabled = true; $('f-guardar').textContent = 'Guardando…';
  try {
    const r = await pedir('guardar', { d, fotos: fotosNuevas, igual });
    if (r.error === 'repetida') return repetida(r.otra);
    if (!r.ok) return err(r.texto || 'No se pudo guardar.');
    actualizar(r);
    aviso(edit ? 'Carga actualizada.' : 'Equipo cargado.' + (d.pase ? ' Quedó pedido el pase a buen estado.' : ''));
    limpiarForm();
  } catch (x) { if (x.message) err(x.message); } finally { $('f-guardar').disabled = false; $('f-guardar').textContent = 'Guardar'; }
}
function repetida(c) {
  dialogo('Este equipo ya está cargado',
    '<p>Lo cargó ' + esc(yo.quien[c.por] || c.por) + ' el ' + esc(fechaHora(c.alta)) + ': <strong>' + esc(c.desc || '') + '</strong> · activo ' + esc(c.activo || '—') + ' · serie ' + esc(c.serie || '—') + ' · ' + esc(c.estado) + '.</p>' +
    '<p>Si es el mismo equipo, abrí esa carga y actualizala. Si es otro equipo con el mismo número, guardalo igual y Nacho lo revisa.</p>' +
    '<div class="acciones"><button type="button" class="sec" id="r-igual">Guardar igual</button><button type="button" class="pri" id="r-abrir">Abrir esa carga</button></div>');
  $('r-abrir').onclick = () => { $('dialogo').close(); abrirCarga(c); };
  $('r-igual').onclick = () => { $('dialogo').close(); guardar(true); };
}

// ---------- Depósitos y censo ----------
// Cada equipo del listado de Chess se marca «Está» o «No está». Si ya se relevó con fotos, cuenta como «Está».
const claveFila = (dep, f) => dep + '|' + f[0] + '|' + f[1];
function estadoRelevado(f) {
  const cs = cargasDe(f[0], f[1]);
  if (!cs.length) return null;
  return cs.sort((a, b) => (b.cambio || '').localeCompare(a.cambio || ''))[0];
}
function censoDe(dep, f, c) {
  const m = (yo.censo || {})[claveFila(dep, f)];
  if (m) return m.e;
  return c ? 'esta' : '';
}
// Marca por equipo: si está físicamente o no. ('buen' / 'mal' son marcas de la versión 11: valen como Está.)
const grupoDe = (e) => (!e ? 'sin' : e === 'no' ? 'no' : 'esta');
const filasDe = (dep) => ((yo.depositos[dep] || {}).filas) || [];
function pintarDepositos() {
  const deps = Object.keys(yo.nombres), tramos = [['todos', 'Todos'], ...deps.map((d) => [d, yo.nombres[d]])], mira = F.dep === 'todos' ? deps : [F.dep];
  const cant = (d) => (d === 'todos' ? deps : [d]).reduce((t, x) => t + filasDe(x).length, 0);
  $('dep-tramos').innerHTML = tramos.map(([d, t]) => '<button type="button" data-dep="' + d + '" aria-pressed="' + (F.dep === d) + '">' + esc(t) + ' <span>' + cant(d) + '</span></button>').join('');
  $('dep-tramos').querySelectorAll('[data-dep]').forEach((b) => { b.onclick = () => { F.dep = b.dataset.dep; pintarDepositos(); }; });
  const q = normal(F.q).trim();
  const todas = mira.flatMap((dep) => filasDe(dep).map((f) => { const c = estadoRelevado(f), e = censoDe(dep, f, c); return { dep, f, c, e, g: grupoDe(e) }; }));
  const n = { todos: todas.length, sin: 0, esta: 0, no: 0 };
  todas.forEach((x) => { n[x.g]++; });
  const listados = mira.filter((d) => yo.depositos[d]), fechas = [...new Set(listados.map((d) => yo.depositos[d].fecha))];
  const al = fechas.length === 1 ? fecha(fechas[0] + 'T12:00') : listados.map((d) => yo.nombres[d] + ' ' + fecha(yo.depositos[d].fecha + 'T12:00')).join(', ');
  $('dep-info').innerHTML = listados.length ? 'Listado de Chess al ' + esc(al) + '. <strong>Revisados ' + (n.todos - n.sin) + ' de ' + n.todos + '</strong>. Marcá si cada equipo está o no; tocalo para cargarlo con fotos.' : 'Nacho todavía no cargó ' + (F.dep === 'todos' ? 'los depósitos.' : 'este depósito.');
  const grupos = [['todos', 'Todos'], ['sin', 'Sin revisar'], ['esta', 'Están'], ['no', 'No están']];
  $('dep-filtro').innerHTML = grupos.map(([k, t]) => '<button type="button" data-rel="' + k + '" aria-pressed="' + (F.rel === k) + '">' + t + ' <span>' + n[k] + '</span></button>').join('');
  $('dep-filtro').querySelectorAll('[data-rel]').forEach((b) => { b.onclick = () => { F.rel = b.dataset.rel; pintarDepositos(); }; });
  const coincide = todas.filter((x) => !q || normal(x.f.slice(0, 5).join(' ')).includes(q));
  const ver = coincide.filter((x) => F.rel === 'todos' || x.g === F.rel), ocultos = q && !ver.length ? coincide.length : 0;
  $('dep-lista').innerHTML = ver.slice(0, 400).map((x, i) => {
    const c = x.c, est = c ? '<span class="chip ' + (c.estado === 'Apto para usar' ? 'verde' : c.estado === 'Para desguace' ? 'rojo' : 'amarillo') + '">' + esc(c.estado) + ' · ' + fecha(c.alta) + '</span>' + (c.pase ? ' <span class="chip ' + (c.pase.estado === 'Hecho' ? 'verde' : c.pase.estado === 'Rechazado' ? 'rojo' : 'azul') + '">Pase ' + esc(c.pase.estado.toLowerCase()) + '</span>' : '') : '';
    const m = (yo.censo || {})[claveFila(x.dep, x.f)], donde = x.g === 'no' ? 'No está' : 'Está';
    const quien = m ? '<span class="marca-quien">' + esc(donde) + ' · ' + esc(nombreDe(m.u)) + ' ' + esc(fechaHora(m.t)) + '</span>' : (c ? '<span class="marca-quien">' + esc(donde) + ' · cargado por ' + esc(nombreDe(c.por)) + ' ' + esc(fechaHora(c.alta)) + '</span>' : '');
    const boton = (k, t) => '<button type="button" data-m="' + k + '" data-i="' + i + '" aria-pressed="' + (x.g === k) + '">' + t + '</button>';
    return '<li class="equipo ' + (x.e ? 'e-' + x.g : '') + '"><button type="button" class="fila" data-i="' + i + '"><strong>' + esc(x.f[2]) + '</strong><span>Activo ' + esc(x.f[0] || '—') + ' · Serie ' + esc(x.f[1] || '—') + '</span>' +
      (F.dep === 'todos' ? '<span class="en-chess">En Chess: <span class="chip dep-' + x.dep + '">' + esc(yo.nombres[x.dep]) + '</span></span>' : '') + (est ? '<span>' + est + '</span>' : '') + quien + '</button>' +
      '<div class="marcas" role="group" aria-label="¿El equipo está?">' + boton('esta', 'Está') + boton('no', 'No está') + '</div></li>';
  }).join('') + (ver.length > 400 ? '<li class="nota">Hay ' + ver.length + ': buscá para ver el resto.</li>' : '') +
    (ocultos ? '<li class="nota">Hay ' + ocultos + ' con esa búsqueda, pero en otro filtro. <button type="button" id="dep-sinfiltro" class="sec">Ver en Todos</button></li>' : !ver.length ? '<li class="nota">' + (q ? 'Ningún equipo coincide con la búsqueda' + (F.dep === 'todos' ? ' en los 3 depósitos.' : '. Probá en Todos.') : 'No hay equipos para mostrar.') + '</li>' : '');
  // El resto de los equipos de Chess (instalados, de baja o en stock sin depósito): solo al buscar en Todos.
  const qc = q.replace(/[^A-Z0-9]/g, ''), otros = F.dep === 'todos' && F.rel === 'todos' && qc.length >= 3 ? fueraDeDeposito().filter((f) => normal(f.slice(0, 5).join(' ')).includes(q)) : [];
  $('dep-otros').innerHTML = otros.length ? '<h2>Fuera de los depósitos, según Chess al ' + esc(instFecha()) + ' (' + otros.length + ')</h2><ul class="lista">' + otros.slice(0, 60).map((f) =>
    '<li class="equipo suelto"><div class="fila"><strong>' + esc(f[2]) + '</strong><span>Activo ' + esc(f[0] || '—') + ' · Serie ' + esc(f[1] || '—') + '</span><span>' + lugarChip(f) + (esInst(f) ? ' Cliente ' + esc(cliTxt(f)) + esc(colocado(f[5])) : '') + '</span></div></li>').join('') +
    (otros.length > 60 ? '<li class="nota">Se muestran 60: escribí más datos para achicar la búsqueda.</li>' : '') + '</ul>' : '';
  if (ocultos) $('dep-sinfiltro').onclick = () => { F.rel = 'todos'; pintarDepositos(); };
  $('dep-lista').querySelectorAll('.fila[data-i]').forEach((b) => {
    b.onclick = () => { const x = ver[+b.dataset.i]; if (x.c) return abrirCarga(x.c); siSePuede(() => { limpiarForm({ activo: claveActivo(x.f[0]) ? x.f[0] : '', serie: x.f[1], desc: x.f[2], marca: x.f[3], dep: x.dep, clave: claveFila(x.dep, x.f) }); ir('cargar'); }); };
  });
  $('dep-lista').querySelectorAll('[data-m]').forEach((b) => {
    b.onclick = () => {
      const x = ver[+b.dataset.i], m = b.dataset.m, saca = b.getAttribute('aria-pressed') === 'true';
      if (x.g === 'sin') return marcar(x, m);
      // Ya tenía marca o una carga con fotos: se confirma antes de sacarla o cambiarla.
      const eq = '<p><strong>' + esc(x.f[2]) + '</strong><br>Activo ' + esc(x.f[0] || '—') + ' · Serie ' + esc(x.f[1] || '—') + '</p>', n = x.c ? (x.c.fotos || []).length : 0;
      const carga = x.c ? 'La carga de ' + esc(nombreDe(x.c.por)) + ' del ' + esc(fecha(x.c.alta)) + ' (' + cuantas(n, 'foto', 'fotos') + ' y datos)' : '';
      if (saca && m === 'esta' && x.c) return confirmar('Este equipo tiene una carga guardada', eq + '<p>' + carga + ' no se borra, y por eso el equipo sigue contando como «Está». Si ya no está en el depósito, marcá «No está».</p>', 'Marcar «No está»', () => marcar(x, 'no'));
      if (saca) return confirmar('¿Quitar la marca «' + (m === 'no' ? 'No está' : 'Está') + '»?', eq + '<p>' + (x.c ? 'Vuelve a contar como «Está», porque tiene una carga con fotos.' : 'El equipo vuelve a quedar sin revisar.') + '</p>', 'Quitar la marca', () => marcar(x, ''));
      confirmar('¿Cambiar a «' + (m === 'no' ? 'No está' : 'Está') + '»?', eq + '<p>Ahora figura como «' + (m === 'no' ? 'Está' : 'No está') + '».' + (carga ? ' ' + carga + ' no se borra: queda en Cargados.' : '') + '</p>', 'Cambiar', () => marcar(x, m));
    };
  });
}
async function marcar(x, e) {
  const k = claveFila(x.dep, x.f), antes = (yo.censo || {})[k];
  yo.censo = yo.censo || {}; if (e) yo.censo[k] = { e, u: yo.u, t: new Date().toISOString() }; else delete yo.censo[k];
  pintarDepositos();
  try { const r = await pedir('censo', { clave: k, e }); if (r.ok) yo.censo = r.censo; } catch (z) { if (antes) yo.censo[k] = antes; else delete yo.censo[k]; pintarDepositos(); if (z.message) aviso(z.message); }
}
$('dep-copiar').onclick = async () => {
  const lineas = [], juntar = (titulo, g) => {
    for (const d of Object.keys(yo.nombres)) {
      const l = filasDe(d).map((f) => ({ f, e: ((yo.censo || {})[claveFila(d, f)] || {}).e })).filter((x) => grupoDe(x.e) === g);
      if (l.length) lineas.push(titulo(d) + ' (' + l.length + '):', ...l.map((x, i) => (i + 1) + '. ' + x.f[2] + ' - activo ' + (x.f[0] || '—') + ' - serie ' + (x.f[1] || '—')), '');
    }
  };
  juntar((d) => 'En Chess figura en ' + yo.nombres[d].toLowerCase() + ', pero no está', 'no');
  if (!lineas.length) return aviso('No hay equipos marcados «No está».');
  const t = 'Equipos que figuran en Chess y no están en el depósito:\n\n' + lineas.join('\n');
  try { await navigator.clipboard.writeText(t); aviso('Lista copiada.'); } catch { dialogo('Los que no están', '<textarea class="copiable" rows="12" readonly>' + esc(t) + '</textarea>'); }
};
$('dep-q').oninput = (e) => { F.q = e.target.value; pintarDepositos(); };

// ---------- Cargados ----------
function pintarCargas() {
  const todas = vivas().sort((a, b) => (b.cambio || '').localeCompare(a.cambio || ''));
  const filtros = [['todas', 'Todas', () => true], ['pedidos', 'Pases pedidos', (c) => c.pase && c.pase.estado === 'Pedido'], ['hechos', 'Pases hechos', (c) => c.pase && c.pase.estado === 'Hecho'],
    ['fuera', 'No están en sistema', (c) => !enSistema(c.activo, c.serie).length], ['repetidos', 'Repetidos', (c) => cargasDe(c.activo, c.serie, c.id).length > 0]];
  $('c-filtro').innerHTML = filtros.map(([k, t, f]) => '<button type="button" data-cf="' + k + '" aria-pressed="' + (F.cf === k) + '">' + t + ' <span>' + todas.filter(f).length + '</span></button>').join('');
  $('c-filtro').querySelectorAll('[data-cf]').forEach((b) => { b.onclick = () => { F.cf = b.dataset.cf; pintarCargas(); }; });
  const q = normal(F.cq).trim(), f = filtros.find((x) => x[0] === F.cf)[2];
  const ver = todas.filter((c) => f(c) && (!q || normal([c.activo, c.serie, c.desc, c.marca, c.nota].join(' ')).includes(q)));
  $('c-lista').innerHTML = ver.map((c) => {
    const sis = enSistema(c.activo, c.serie), deps = [...new Set(sis.map((x) => yo.nombres[x.dep]))];
    const pase = c.pase ? '<span class="chip ' + (c.pase.estado === 'Hecho' ? 'verde' : c.pase.estado === 'Rechazado' ? 'rojo' : 'azul') + '">Pase a buen estado: ' + esc(c.pase.estado.toLowerCase()) + (c.pase.resuelto ? ' ' + fecha(c.pase.resuelto) : '') + '</span>' : '';
    const admin = (yo.rol === 'admin' || yo.rol === 'sistema') && c.pase ? '<div class="acciones chicas">' + (c.pase.estado !== 'Hecho' ? '<button type="button" class="pri" data-pase="Hecho" data-id="' + esc(c.id) + '">Hecho en sistema</button>' : '') +
      (c.pase.estado === 'Pedido' ? '<button type="button" class="sec" data-pase="Rechazado" data-id="' + esc(c.id) + '">Rechazar</button>' : '<button type="button" class="sec" data-pase="Pedido" data-id="' + esc(c.id) + '">Volver a pedido</button>') + '</div>' : '';
    return '<li class="tarjeta"><div class="miniaturas">' + (c.fotos || []).map((id) => '<img data-foto="' + esc(id) + '" alt="Foto de ' + esc(c.desc || 'equipo') + '">').join('') + '</div>' +
      '<div class="datos"><strong>' + esc(c.desc || 'Equipo sin descripción') + '</strong>' +
      '<span>Activo ' + esc(c.activo || '—') + ' · Serie ' + esc(c.serie || '—') + (c.marca ? ' · ' + esc(c.marca) : '') + '</span>' +
      '<span><span class="chip ' + (c.estado === 'Apto para usar' ? 'verde' : c.estado === 'Para desguace' ? 'rojo' : 'amarillo') + '">' + esc(c.estado) + '</span> ' + pase + '</span>' +
      '<span class="nota">' + (deps.length ? 'En sistema: ' + esc(deps.join(' y ')) : '⚠ No está en ningún depósito cargado') + ' · ' + esc(yo.quien[c.por] || c.por) + ' ' + esc(fechaHora(c.alta)) + '</span>' +
      (c.nota ? '<span class="nota">' + esc(c.nota) + '</span>' : '') + admin +
      ((c.por === yo.u || yo.rol === 'admin') ? '<div class="acciones chicas"><button type="button" class="sec" data-editar="' + esc(c.id) + '">Editar</button><button type="button" class="sec" data-anular="' + esc(c.id) + '">Borrar</button></div>' : '') + '</div></li>';
  }).join('') || '<li class="nota">No hay cargas para mostrar.</li>';
  $('c-lista').querySelectorAll('[data-editar]').forEach((b) => { b.onclick = () => abrirCarga(yo.cargas.find((c) => c.id === b.dataset.editar)); });
  $('c-lista').querySelectorAll('[data-anular]').forEach((b) => { b.onclick = () => anular(b.dataset.anular); });
  $('c-lista').querySelectorAll('[data-pase]').forEach((b) => { b.onclick = () => marcarPase(b.dataset.id, b.dataset.pase); });
  cargarFotos($('c-lista'));
}
$('c-q').oninput = (e) => { F.cq = e.target.value; pintarCargas(); };
async function anular(id) {
  const c = yo.cargas.find((x) => x.id === id);
  dialogo('Borrar la carga', '<p>¿Borrar la carga de <strong>' + esc(c.desc || c.activo || c.serie) + '</strong> del ' + esc(fecha(c.alta)) + '? Queda guardada como borrada, no se pierde.</p><div class="acciones"><button type="button" class="sec" data-cerrar>Cancelar</button><button type="button" class="pri" id="b-si">Borrar</button></div>');
  $('b-si').onclick = async () => { $('dialogo').close(); try { const r = await pedir('anular', { id }); if (!r.ok) return aviso(r.texto || 'No se pudo borrar.'); actualizar(r); aviso('Carga borrada.'); } catch (x) { if (x.message) aviso(x.message); } };
}
async function marcarPase(id, estado) {
  try { const r = await pedir('pase', { id, estado }); if (!r.ok) return aviso(r.texto || 'No se pudo marcar.'); actualizar(r); aviso('Pase marcado: ' + estado.toLowerCase() + '.'); } catch (x) { if (x.message) aviso(x.message); }
}
$('c-copiar').onclick = async () => {
  const l = vivas().filter((c) => c.pase && c.pase.estado === 'Pedido');
  if (!l.length) return aviso('No hay pases pedidos.');
  const t = 'Pases de depósito mal estado a buen estado (' + l.length + '):\n' + l.map((c, i) => (i + 1) + '. ' + (c.desc || '') + ' - activo ' + (c.activo || 'sin activo') + ' - serie ' + (c.serie || 'sin serie') + (c.nota ? ' (' + c.nota + ')' : '')).join('\n');
  try { await navigator.clipboard.writeText(t); aviso('Lista copiada.'); } catch { dialogo('Pases pedidos', '<textarea class="copiable" rows="10" readonly>' + esc(t) + '</textarea>'); }
};

// ---------- Contracomodatos ----------
// Cristian carga la ficha → Moni liquida (o devuelve) → Mica lo pasa al depósito → control con Chess al subir listados.
const CC = { f: 'toca', q: '', edit: null, nuevas: [], quedan: [] };
const CC_DEST = { buen: 'Recolocar → Buen estado', mal: 'Mal estado hasta su revisión' };
const ccVivas = () => (yo.contras || []).filter((c) => c.estado !== 'Borrada');
const ccAlerta = (c) => c.estado === 'Terminado' && c.chess && ['no', 'otro', 'sigue'].includes(c.chess.res);
const esCom = (c) => c.tipo === 'comodato';
const ccNom = (c) => esCom(c) ? 'Comodato' : 'Contracomodato';
const ccDestino = (c) => esCom(c) ? '<span class="cc-destino com">' + (c.manual ? 'Comodato manual → después revisa Mica' : 'Comodato de sistema → termina con Moni') + '</span>' : '<span class="cc-destino ' + esc(c.destino) + '">' + esc(CC_DEST[c.destino] || '') + '</span>';
function meToca(c) {
  if (!yo.cc || c.estado === 'Borrada') return false;
  if (yo.rol === 'admin') return ccAlerta(c);
  return (yo.cc.cargar && c.estado === 'Devuelto') || (yo.cc.liquidar && c.estado === 'Para liquidar') || (yo.cc.sistema && c.estado === 'Para pasar');
}
function hace(iso) {
  if (!iso) return '';
  const h = (Date.now() - new Date(iso)) / 36e5;
  return h < 1 ? 'hace menos de 1 hora' : h < 24 ? 'hace ' + Math.floor(h) + ' h' : 'hace ' + Math.floor(h / 24) + ' día' + (Math.floor(h / 24) > 1 ? 's' : '');
}
function pintarContras() {
  const todas = ccVivas().sort((a, b) => (b.cambio || '').localeCompare(a.cambio || ''));
  const filtros = [['toca', 'Me toca', meToca], ['liquidar', 'Para liquidar', (c) => c.estado === 'Para liquidar'], ['pasar', 'Para pasar', (c) => c.estado === 'Para pasar'],
    ['devueltos', 'Devueltos', (c) => c.estado === 'Devuelto'], ['terminados', 'Terminados', (c) => c.estado === 'Terminado'], ['avisos', 'Avisos Chess', ccAlerta], ['comodatos', 'Comodatos', esCom], ['contras', 'Contracomodatos', (c) => !esCom(c)], ['todas', 'Todas', () => true]]
    .filter((x) => !(x[0] === 'toca' && yo.rol === 'admin'));
  $('cc-filtro').innerHTML = filtros.map(([k, t, f]) => '<button type="button" data-ccf="' + k + '" aria-pressed="' + (CC.f === k) + '">' + t + ' <span>' + todas.filter(f).length + '</span></button>').join('');
  $('cc-filtro').querySelectorAll('[data-ccf]').forEach((b) => { b.onclick = () => { CC.f = b.dataset.ccf; pintarContras(); }; });
  const q = normal(CC.q).trim(), f = (filtros.find((x) => x[0] === CC.f) || filtros[filtros.length - 1])[2];
  const ver = todas.filter((c) => f(c) && (!q || normal([ccNom(c), c.numero, c.cliente, c.activo, c.serie, c.desc, c.nota].join(' ')).includes(q)));
  $('cc-lista').innerHTML = ver.map((c) => {
    const paso = [];
    paso.push('Cargó <b>' + esc(nombreDe(c.por)) + '</b> ' + esc(fechaHora(c.alta)));
    if (c.dev) paso.push('Devuelto por <b>' + esc(nombreDe(c.dev.u)) + '</b> ' + esc(fechaHora(c.dev.t)));
    if (c.liq) paso.push('Liquidó <b>' + esc(nombreDe(c.liq.u)) + '</b> ' + esc(fechaHora(c.liq.t)));
    if (c.sis) paso.push('En sistema <b>' + esc(nombreDe(c.sis.u)) + '</b> ' + esc(fechaHora(c.sis.t)));
    const espera = { 'Para liquidar': ['azul', 'Para liquidar (Moni)', c.reenviado || c.alta], 'Para pasar': ['amarillo', esCom(c) ? 'Para revisar en sistema (Mica)' : 'Para pasar a depósito (Mica)', (c.liq || {}).t], Devuelto: ['rojo', 'Devuelto a Cristian', (c.dev || {}).t], Terminado: ['verde', 'Terminado', ''] }[c.estado] || ['gris', c.estado, ''];
    let chess = '';
    if (c.estado === 'Terminado' && esCom(c)) {
      const r = (c.chess || {}).res;
      chess = r === 'ok' ? '<span class="chip verde">Chess: ya no está en el depósito</span>' : r === 'sigue' ? '<span class="cc-alerta">⚠ Liquidado, pero en Chess sigue en ' + esc(yo.nombres[c.chess.dep] || c.chess.dep) + '</span>' : '<span class="nota">Chess: se controla con el próximo listado que suba Nacho.</span>';
    } else if (c.estado === 'Terminado') {
      const r = (c.chess || {}).res, otro = c.destino === 'buen' ? 'Mal estado' : 'Buen estado', dest = c.destino === 'buen' ? 'Buen estado' : 'Mal estado';
      chess = r === 'ok' ? '<span class="chip verde">Chess: está en ' + dest + '</span>' : r === 'no' ? '<span class="cc-alerta">⚠ Terminado, pero en Chess no aparece en ' + dest + '</span>' :
        r === 'otro' ? '<span class="cc-alerta">⚠ Cristian marcó ' + (c.destino === 'buen' ? 'Recolocar' : 'Mal estado') + ', pero en Chess quedó en ' + otro + '</span>' : '<span class="nota">Chess: se controla con el próximo listado que suba Nacho.</span>';
    }
    const b = [];
    if (yo.cc.liquidar && c.estado === 'Para liquidar') b.push('<button type="button" class="pri" data-cc="liquidar" data-id="' + esc(c.id) + '">Liquidado</button>', '<button type="button" class="sec" data-cc="devolver" data-id="' + esc(c.id) + '">Devolver a Cristian</button>');
    if (yo.cc.sistema && c.estado === 'Para pasar') b.push('<button type="button" class="pri" data-cc="sistema" data-id="' + esc(c.id) + '">Hecho en sistema</button>');
    if (yo.cc.cargar && ['Para liquidar', 'Devuelto'].includes(c.estado)) b.push('<button type="button" class="' + (c.estado === 'Devuelto' ? 'pri' : 'sec') + '" data-cc-editar="' + esc(c.id) + '">' + (c.estado === 'Devuelto' ? 'Corregir y reenviar' : 'Editar') + '</button>');
    if ((yo.cc.cargar && ['Para liquidar', 'Devuelto'].includes(c.estado)) || yo.rol === 'admin') b.push('<button type="button" class="sec" data-cc="borrar" data-id="' + esc(c.id) + '">Borrar</button>');
    return '<li class="tarjeta' + (meToca(c) ? ' me-toca' : '') + '"><div class="miniaturas">' + (c.fotos || []).map((id) => '<img data-foto="' + esc(id) + '" alt="Foto del ' + ccNom(c).toLowerCase() + ' ' + esc(c.numero) + '">').join('') + '</div>' +
      '<div class="datos"><strong>' + ccNom(c) + ' N° ' + esc(c.numero) + (c.cliente ? ' · ' + esc(c.cliente) : '') + '</strong>' +
      '<span>' + esc(c.desc || 'Equipo') + ' · activo ' + esc(c.activo || '—') + ' · serie ' + esc(c.serie || '—') + '</span>' +
      ccDestino(c) +
      '<span><span class="chip ' + espera[0] + '">' + esc(espera[1]) + '</span> ' + (espera[2] ? '<span class="nota">' + esc(hace(espera[2])) + '</span>' : '') + '</span>' +
      (c.estado === 'Devuelto' && c.dev ? '<span class="cc-alerta">Motivo: ' + esc(c.dev.nota) + '</span>' : '') +
      '<span class="cc-paso">' + paso.join(' → ') + '</span>' + chess +
      (c.nota ? '<span class="nota">Nota: ' + esc(c.nota) + '</span>' : '') + (c.liq && c.liq.nota ? '<span class="nota">Nota de Moni: ' + esc(c.liq.nota) + '</span>' : '') + (c.sis && c.sis.nota ? '<span class="nota">Nota de Mica: ' + esc(c.sis.nota) + '</span>' : '') +
      (b.length ? '<div class="acciones chicas">' + b.join('') + '</div>' : '') + '</div></li>';
  }).join('') || '<li class="nota">' + (CC.f === 'toca' ? 'No tenés nada pendiente.' : 'No hay papeles para mostrar.') + '</li>';
  $('cc-lista').querySelectorAll('[data-cc]').forEach((x) => { x.onclick = () => ccAccion(x.dataset.id, x.dataset.cc); });
  $('cc-lista').querySelectorAll('[data-cc-editar]').forEach((x) => { x.onclick = () => ccAbrir(yo.contras.find((c) => c.id === x.dataset.ccEditar)); });
  cargarFotos($('cc-lista'));
}
$('cc-q').oninput = (e) => { CC.q = e.target.value; pintarContras(); };
function ccAccion(id, ac) {
  const c = yo.contras.find((x) => x.id === id), dest = '<p class="cc-destino ' + esc(c.destino) + '">' + esc(CC_DEST[c.destino]) + '</p>', nom = ccNom(c).toLowerCase(), equipo = esc(c.desc || 'Equipo') + ', activo ' + esc(c.activo || '—') + ', serie ' + esc(c.serie || '—');
  const elegir = '<fieldset><legend>¿Cómo se hizo el comodato?</legend><div class="opciones"><label class="opcion"><input type="radio" name="cc-d-manual" value="no"' + (c.manual ? '' : ' checked') + '> De sistema: queda terminado</label><label class="opcion"><input type="radio" name="cc-d-manual" value="si"' + (c.manual ? ' checked' : '') + '> Manual: pasa a Mica para revisar el serial</label></div></fieldset>';
  const t = { liquidar: esCom(c) ? ['Liquidar comodato', '<p>¿Liquidaste el comodato <strong>N° ' + esc(c.numero) + '</strong> (' + equipo + ')?</p>' + elegir, 'Nota (opcional)', 'Liquidado'] : ['Liquidar contracomodato', '<p>¿Liquidaste en Chess el contracomodato <strong>N° ' + esc(c.numero) + '</strong>? Le aparece a Mica para pasar el equipo a:</p>' + dest, 'Nota para Mica (opcional)', 'Liquidado, avisar a Mica'],
    devolver: ['Devolver a Cristian', '<p>El ' + nom + ' <strong>N° ' + esc(c.numero) + '</strong> vuelve a Cristian para que lo corrija.</p>', 'Qué hay que corregir (obligatorio)', 'Devolver'],
    sistema: esCom(c) ? ['Revisar en sistema', '<p>Comodato manual <strong>N° ' + esc(c.numero) + '</strong> (' + equipo + '). ¿Ya revisaste en sistema si había que cambiar el serial?</p>', 'Nota (opcional, ej.: cambié el serial)', 'Hecho en sistema'] : ['Pasar en sistema', '<p>¿Pasaste en Chess el equipo del contracomodato <strong>N° ' + esc(c.numero) + '</strong> (' + equipo + ') a este depósito?</p>' + dest, 'Nota (opcional)', 'Hecho en sistema'],
    borrar: ['Borrar ' + nom, '<p>¿Borrar la ficha del ' + nom + ' <strong>N° ' + esc(c.numero) + '</strong>? Queda guardada como borrada en el registro.</p>', 'Motivo (opcional)', 'Borrar'] }[ac];
  dialogo(t[0], t[1] + '<label>' + esc(t[2]) + ' <textarea id="cc-d-nota" rows="2" maxlength="200"></textarea></label><p id="cc-d-error" class="error" role="alert"></p><div class="acciones"><button type="button" class="sec" data-cerrar>Cancelar</button><button type="button" class="pri" id="cc-d-si">' + esc(t[3]) + '</button></div>');
  $('cc-d-si').onclick = async () => {
    const nota = $('cc-d-nota').value.trim();
    if (ac === 'devolver' && !nota) { $('cc-d-error').textContent = 'Escribí qué hay que corregir.'; return; }
    $('cc-d-si').disabled = true;
    try {
      const m = document.querySelector('input[name=cc-d-manual]:checked'), manual = m ? m.value === 'si' : undefined;
      const r = await pedir('ccAccion', { id, ac, nota, manual });
      if (!r.ok) { $('cc-d-error').textContent = r.texto || 'No se pudo.'; $('cc-d-si').disabled = false; return; }
      $('dialogo').close(); actualizar(r);
      aviso({ liquidar: esCom(c) && !manual ? 'Liquidado. Comodato terminado.' : 'Liquidado. Ya le aparece a Mica.', devolver: 'Devuelto a Cristian.', sistema: 'Listo: ' + nom + ' terminado.', borrar: 'Ficha borrada.' }[ac]);
    } catch (x) { $('cc-d-error').textContent = x.message || 'No se pudo.'; $('cc-d-si').disabled = false; }
  };
}
// Formulario de Cristian
function ccAbrir(c) {
  CC.edit = c || null; CC.nuevas = []; CC.quedan = c ? (c.fotos || []).slice() : [];
  $('cc-titulo').textContent = c ? (c.estado === 'Devuelto' ? 'Corregir ' : 'Editar ') + ccNom(c).toLowerCase() + ' N° ' + c.numero : 'Cargar comodato o contracomodato';
  document.querySelectorAll('input[name=cc-tipo]').forEach((x) => { x.checked = !!c && x.value === (c.tipo || 'contra'); });
  document.querySelectorAll('input[name=cc-manual]').forEach((x) => { x.checked = !!c && esCom(c) && x.value === (c.manual ? 'si' : 'no'); });
  for (const k of ['numero', 'cliente', 'activo', 'serie', 'desc', 'nota']) $('cc-' + k).value = (c && c[k]) || '';
  document.querySelectorAll('input[name=cc-destino]').forEach((x) => { x.checked = !!c && x.value === c.destino; });
  $('cc-error').textContent = (c && c.estado === 'Devuelto' && c.dev) ? 'Devuelto por ' + nombreDe(c.dev.u) + ': ' + c.dev.nota : '';
  $('cc-guardar').textContent = c && c.estado === 'Devuelto' ? 'Guardar y reenviar a Moni' : 'Guardar';
  $('cc-form').hidden = false; $('cc-nuevo').hidden = true;
  ccFotos(); ccTipo(); ccChequear(); ccCliente(); traerInstalados();
  if (vista !== 'contras') ir('contras');
  $('cc-form').scrollIntoView({ block: 'start' }); $('cc-numero').focus();
}
// Muestra lo que corresponde a cada papel: comodato (manual o de sistema) o contracomodato (destino).
function ccTipo() {
  const t = document.querySelector('input[name=cc-tipo]:checked'), com = !!t && t.value === 'comodato';
  $('cc-manual-caja').hidden = !com; $('cc-destino-caja').hidden = !t || com;
  $('cc-num-txt').textContent = com ? 'N° de comodato' : 'N° de contracomodato';
  $('cc-fotos-txt').textContent = com ? 'Fotos (del comodato firmado y de la chapa)' : 'Fotos (del contracomodato y de la chapa)';
}
document.querySelectorAll('input[name=cc-tipo]').forEach((x) => { x.onchange = ccTipo; });
function ccCerrar() { CC.edit = null; $('cc-form').hidden = true; $('cc-nuevo').hidden = false; }
$('cc-nuevo').onclick = () => ccAbrir(null);
$('cc-cancelar').onclick = ccCerrar;
for (const k of ['activo', 'serie']) $('cc-' + k).addEventListener('input', () => { clearTimeout(tChequeo); tChequeo = setTimeout(ccChequear, 250); });
function ccChequear() {
  const activo = $('cc-activo').value, serie = $('cc-serie').value, caja = $('cc-chequeo');
  if (!claveActivo(activo) && !claveSerie(serie)) { caja.innerHTML = ''; return; }
  const sis = enSistema(activo, serie), a = claveActivo(activo), s = claveSerie(serie);
  const abiertas = ccVivas().filter((c) => c !== CC.edit && c.estado !== 'Terminado' && ((a && claveActivo(c.activo) === a) || (s && claveSerie(c.serie) === s)));
  let h = abiertas.map((c) => '<div class="alerta">⚠ Este equipo ya está en el ' + ccNom(c).toLowerCase() + ' N° ' + esc(c.numero) + ' (' + esc(c.estado.toLowerCase()) + ').</div>').join('');
  h += sis.length ? '<div class="info">En Chess figura en: ' + sis.map((x) => esc(yo.nombres[x.dep]) + ' (' + esc(x.f[2]) + ', activo ' + esc(x.f[0] || '—') + ', serie ' + esc(x.f[1] || '—') + ')').join('; ') + '</div>' : '';
  if (sis.length && !$('cc-desc').value) $('cc-desc').value = sis[0].f[2];
  const ins = instDe(activo, serie);
  if (ins.length) {
    h += '<div class="info">Instalado según Chess' + (instFecha() ? ' (al ' + instFecha() + ')' : '') + ' en: ' + ins.map((f) => 'cliente ' + esc(cliTxt(f)) + ' (' + esc(f[2]) + ', activo ' + esc(f[0] || '—') + ', serie ' + esc(f[1] || '—') + esc(colocado(f[5])) + ')').join('; ') + '</div>';
    const f = ins[0];
    if (!$('cc-desc').value) $('cc-desc').value = f[2];
    if (!$('cc-cliente').value.trim()) { $('cc-cliente').value = cliTxt(f); ccCliente(); }
  } else if (!sis.length && restoDe(activo, serie).length) {
    const l = restoDe(activo, serie);
    h += '<div class="alerta">⚠ En Chess no está instalado: ' + l.slice(0, 5).map((f) => esc(lugarTxt(f).toLowerCase()) + ' (' + esc(f[2]) + ', activo ' + esc(f[0] || '—') + ', serie ' + esc(f[1] || '—') + ')').join('; ') + '.</div>';
    if (!$('cc-desc').value) $('cc-desc').value = l[0][2];
  } else if (!sis.length && INST) {
    h += '<div class="alerta">No figura en Chess: ni en el archivo de equipos (al ' + esc(instFecha()) + ') ni en los depósitos. Completá los datos a mano.</div>';
  }
  caja.innerHTML = h;
}
// Al escribir el cliente (código o nombre) muestra los equipos que tiene instalados según Chess; se toca uno y completa la ficha.
function ccCliente() {
  const caja = $('cc-equipos'), q = $('cc-cliente').value.trim();
  if (!INST || q.length < 3) { caja.innerHTML = ''; return; }
  const cod = cliCod(q.split(' ')[0]);
  let filas = cod ? instIdx.get('C' + cod) || [] : [];
  if (!cod) { const n = normal(q); filas = (INST.filas || []).filter((f) => esInst(f) && normal(f[4]).includes(n)); }
  if (!filas.length) {
    caja.innerHTML = cod ? '<div class="alerta">El cliente ' + esc(cod) + ' no tiene equipos instalados según Chess (al ' + esc(instFecha()) + '). Si el equipo es de este cliente, completalo a mano.</div>' : '';
    return;
  }
  const clientes = new Set(filas.map((f) => f[3]));
  if (clientes.size > 6) { caja.innerHTML = '<div class="info">Hay ' + clientes.size + ' clientes con ese nombre. Escribí el código del cliente.</div>'; return; }
  const a = claveActivo($('cc-activo').value), s = claveSerie($('cc-serie').value);
  caja.innerHTML = '<div class="info">Equipos instalados según Chess (al ' + esc(instFecha()) + '). Tocá el que corresponde:<ul class="inst-lista">' +
    filas.slice(0, 30).map((f, i) => {
      const es = (a && claveActivo(f[0]) === a) || (s && claveSerie(f[1]) === s);
      return '<li><span><strong>' + esc(f[2]) + '</strong><small>Cliente ' + esc(cliTxt(f)) + ' · activo ' + esc(f[0] || '—') + ' · serie ' + esc(f[1] || '—') + esc(colocado(f[5])) + '</small></span>' +
        (es ? '<span class="chip verde">Elegido</span>' : '<button type="button" class="sec" data-inst="' + i + '">Usar este</button>') + '</li>';
    }).join('') + '</ul></div>';
  caja.querySelectorAll('[data-inst]').forEach((b) => {
    b.onclick = () => {
      const f = filas[+b.dataset.inst];
      $('cc-activo').value = f[0]; $('cc-serie').value = f[1]; $('cc-desc').value = f[2]; $('cc-cliente').value = cliTxt(f);
      ccChequear(); ccCliente();
    };
  });
}
$('cc-cliente').addEventListener('input', () => { clearTimeout(tCliente); tCliente = setTimeout(ccCliente, 300); });
let tCliente = 0;
$('cc-archivo').onchange = async (e) => {
  const lugar = yo.maxFotos - CC.quedan.length - CC.nuevas.length, files = [...e.target.files].slice(0, Math.max(0, lugar));
  e.target.value = '';
  if (!files.length) return aviso('Ya tiene ' + yo.maxFotos + ' fotos. Sacá una para sumar otra.');
  for (const f of files) { try { CC.nuevas.push(await achicar(f)); } catch { aviso('No se pudo leer una de las fotos.'); } }
  ccFotos();
};
function ccFotos() {
  const caja = $('cc-fotos');
  caja.innerHTML = CC.quedan.map((id) => '<figure><img data-foto="' + esc(id) + '" alt="Foto guardada"><button type="button" class="quitar" data-q-id="' + esc(id) + '" aria-label="Sacar foto">×</button></figure>').join('') +
    CC.nuevas.map((u, i) => '<figure><img src="' + u + '" alt="Foto nueva"><button type="button" class="quitar" data-q="' + i + '" aria-label="Sacar foto">×</button></figure>').join('');
  caja.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { CC.nuevas.splice(+b.dataset.q, 1); ccFotos(); }; });
  caja.querySelectorAll('[data-q-id]').forEach((b) => { b.onclick = () => { CC.quedan = CC.quedan.filter((x) => x !== b.dataset.qId); ccFotos(); }; });
  $('cc-mas').hidden = CC.quedan.length + CC.nuevas.length >= yo.maxFotos;
  cargarFotos(caja);
}
$('cc-form').onsubmit = async (e) => { e.preventDefault(); await ccGuardar(false); };
async function ccGuardar(igual) {
  const err = (t) => { $('cc-error').textContent = t; }, dest = document.querySelector('input[name=cc-destino]:checked'), tipo = document.querySelector('input[name=cc-tipo]:checked'), man = document.querySelector('input[name=cc-manual]:checked');
  const com = !!tipo && tipo.value === 'comodato', papel = com ? 'comodato' : 'contracomodato';
  const d = { id: CC.edit ? CC.edit.id : '', numero: $('cc-numero').value.trim(), cliente: $('cc-cliente').value.trim(), activo: $('cc-activo').value.trim(), serie: $('cc-serie').value.trim(),
    desc: $('cc-desc').value.trim(), nota: $('cc-nota').value.trim(), tipo: tipo ? tipo.value : '', destino: com ? '' : dest ? dest.value : '', manual: com && !!man && man.value === 'si', quedan: CC.quedan };
  if (!tipo) return err('Elegí si es un comodato o un contracomodato.');
  if (!d.numero) return err('Cargá el número de ' + papel + '.');
  if (!claveActivo(d.activo) && !claveSerie(d.serie)) return err('Cargá el número de activo o el número de serie.');
  if (com && !man) return err('Elegí si el comodato es de sistema o manual.');
  if (!com && !d.destino) return err('Elegí qué anotaste en el contracomodato: recolocar o mal estado.');
  if (!CC.quedan.length && !CC.nuevas.length) return err('Sacale una foto al ' + (com ? 'comodato firmado' : 'contracomodato') + '.');
  err(''); $('cc-guardar').disabled = true;
  try {
    const r = await pedir('ccGuardar', { d, fotos: CC.nuevas, igual });
    if (r.error === 'repetida') {
      dialogo((com ? 'Comodato' : 'Contracomodato') + ' repetido', '<p>' + esc(r.texto) + '</p><p>Si es otro equipo del mismo ' + papel + ', guardalo igual.</p><div class="acciones"><button type="button" class="sec" data-cerrar>Cancelar</button><button type="button" class="pri" id="cc-igual">Guardar igual</button></div>');
      $('cc-igual').onclick = () => { $('dialogo').close(); ccGuardar(true); };
      return;
    }
    if (!r.ok) return err(r.texto || 'No se pudo guardar.');
    const reenvio = CC.edit && CC.edit.estado === 'Devuelto';
    ccCerrar(); actualizar(r);
    aviso(reenvio ? 'Corregido y reenviado a Moni.' : d.id ? 'Ficha actualizada.' : (com ? 'Comodato' : 'Contracomodato') + ' cargado. Ya le aparece a Moni para liquidar.');
  } catch (x) { if (x.message) err(x.message); } finally { $('cc-guardar').disabled = false; }
}

// ---------- Fotos guardadas: se piden al servidor cuando se ven ----------
const mirador = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { mirador.unobserve(e.target); traerFoto(e.target); } }, { rootMargin: '200px' }) : null;
function cargarFotos(caja) {
  caja.querySelectorAll('img[data-foto]').forEach((img) => {
    img.onclick = () => { if (img.src) { $('v-img').src = img.src; $('visor').showModal(); } };
    if (fotosCache.has(img.dataset.foto)) { img.src = fotosCache.get(img.dataset.foto); return; }
    if (mirador) mirador.observe(img); else traerFoto(img);
  });
}
const enCamino = new Map();
async function traerFoto(img) {
  const id = img.dataset.foto;
  try {
    if (!enCamino.has(id)) enCamino.set(id, pedir('foto', { id }).then((r) => { if (r.ok) fotosCache.set(id, r.img); return r.img; }));
    const src = await enCamino.get(id);
    if (src) img.src = src; else img.alt = 'No se pudo cargar la foto';
  } catch { img.alt = 'No se pudo cargar la foto'; enCamino.delete(id); }
}

// ---------- Registro de cambios (Nacho y Cristian) ----------
let registro = [], R = { quien: '', q: '' };
async function traerRegistro() {
  $('r-info').textContent = 'Trayendo el registro…';
  try { const r = await pedir('registro'); if (r.ok) { registro = r.registro; pintarRegistro(); } }
  catch (x) { $('r-info').textContent = x.message || 'No se pudo traer el registro.'; }
}
function pintarRegistro() {
  const usuarios = [...new Set(registro.map((x) => x.u))];
  $('r-quien').innerHTML = '<option value="">Todos</option>' + usuarios.map((u) => '<option value="' + esc(u) + '"' + (R.quien === u ? ' selected' : '') + '>' + esc(nombreDe(u)) + '</option>').join('');
  const q = normal(R.q).trim();
  const ver = registro.filter((x) => (!R.quien || x.u === R.quien) && (!q || normal([x.ac, x.eq, x.det].join(' ')).includes(q)));
  $('r-info').textContent = ver.length + ' cambio' + (ver.length === 1 ? '' : 's') + (registro.length >= 5000 ? ' (se muestran los últimos 5.000)' : '') + '.';
  $('r-lista').innerHTML = ver.slice(0, 500).map((x) => {
    const tono = /No está|Borró|Rechazó|Quitó/.test(x.ac) ? 'rojo' : /Está»|hecho|Cargó|Pidió/.test(x.ac) ? 'verde' : '';
    return '<li class="evento ' + tono + '"><span class="cuando">' + esc(fechaHora(x.t)) + ' · <strong>' + esc(nombreDe(x.u)) + '</strong></span>' +
      '<strong class="que">' + esc(x.ac) + '</strong>' + (x.eq ? '<span>' + esc(x.eq) + '</span>' : '') + (x.det ? '<span class="nota">' + esc(x.det) + '</span>' : '') + '</li>';
  }).join('') + (ver.length > 500 ? '<li class="nota">Hay ' + ver.length + ': filtrá o buscá para ver el resto.</li>' : '') + (!ver.length ? '<li class="nota">No hay cambios para mostrar.</li>' : '');
}
$('r-quien').onchange = (e) => { R.quien = e.target.value; pintarRegistro(); };
$('r-q').oninput = (e) => { R.q = e.target.value; pintarRegistro(); };
$('r-actualizar').onclick = traerRegistro;

// ---------- Menú, archivos y usuarios ----------
$('menu-boton').onclick = () => { const m = $('menu'); m.hidden = !m.hidden; $('menu-boton').setAttribute('aria-expanded', String(!m.hidden)); };
document.addEventListener('click', (e) => { if (!$('menu').hidden && !e.target.closest('#menu, #menu-boton')) { $('menu').hidden = true; $('menu-boton').setAttribute('aria-expanded', 'false'); } });
document.querySelectorAll('[data-menu]').forEach((b) => {
  b.onclick = async () => {
    $('menu').hidden = true;
    if (b.dataset.menu === 'salir') { try { await pedir('salir'); } catch { /* igual sale */ } local.set('sesion', null); location.reload(); }
    if (b.dataset.menu === 'archivos') archivos();
    if (b.dataset.menu === 'usuarios') usuarios();
    if (b.dataset.menu === 'planilla') { if (yo.planilla) window.open(yo.planilla, '_blank', 'noopener'); else aviso('La planilla se crea con el primer cambio.'); }
  };
});
const instResumen = (m) => m.n + ' instalados' + (m.stock || m.baja ? ', ' + (m.stock || 0) + ' en stock y ' + (m.baja || 0) + ' de baja' : '');
function archivos() {
  const hoy = new Date().toISOString().slice(0, 10);
  dialogo('Cargar archivos de Chess', '<p>Subí el listado de cada depósito como lo baja Chess (Excel). Cada archivo reemplaza al anterior de ese depósito.</p>' +
    Object.keys(yo.nombres).map((d) => '<div class="subida"><strong>' + esc(yo.nombres[d]) + '</strong><span class="nota">' + (yo.depositos[d] ? 'Hoy: ' + yo.depositos[d].filas.length + ' equipos al ' + fecha(yo.depositos[d].fecha + 'T12:00') : 'Sin cargar') + '</span>' +
      '<input type="file" accept=".xlsx" data-subir="' + d + '" aria-label="Archivo de ' + esc(yo.nombres[d]) + '"></div>').join('') +
    '<div class="subida"><strong>Todos los equipos (activos fijos)</strong><span class="nota" id="a-inst-nota">' + (yo.inst ? 'Hoy: ' + instResumen(yo.inst) + ' al ' + fecha(yo.inst.fecha + 'T12:00') : 'Sin cargar') + '</span>' +
      '<input type="file" accept=".xlsx" id="a-inst" aria-label="Archivo de todos los equipos"></div>' +
    '<p class="nota">«Todos los equipos» es el archivo de activos fijos de Chess: trae los instalados, los que están en stock y los de baja. Sirve para buscar cualquier equipo y para los comodatos. No dice en qué depósito está cada uno: para eso van los 3 listados de arriba.</p>' +
    '<label>Fecha del listado <input type="date" id="a-fecha" value="' + hoy + '"></label><p id="a-estado" class="nota" role="status"></p>');
  $('a-inst').onchange = async () => {
    const inp = $('a-inst'), f = inp.files[0], est = $('a-estado');
    if (!f) return;
    try {
      est.textContent = 'Leyendo ' + f.name + '…';
      const filas = await Lectura.instalados(f);
      est.textContent = 'Subiendo ' + filas.length + ' equipos…';
      const r = await pedir('subirInstalados', { filas, fecha: $('a-fecha').value || hoy, archivo: f.name });
      if (!r.ok) throw new Error('No se pudo subir.');
      actualizar(r);
      est.textContent = 'Listo: ' + filas.length + ' equipos (' + instResumen(yo.inst) + ').';
      $('a-inst-nota').textContent = 'Hoy: ' + instResumen(yo.inst) + ' al ' + fecha(yo.inst.fecha + 'T12:00');
    } catch (x) { est.textContent = x.message || 'No se pudo leer el archivo.'; }
    inp.value = '';
  };
  $('g-cuerpo').querySelectorAll('[data-subir]').forEach((inp) => {
    inp.onchange = async () => {
      const f = inp.files[0], dep = inp.dataset.subir, est = $('a-estado');
      if (!f) return;
      try {
        est.textContent = 'Leyendo ' + f.name + '…';
        const filas = await Lectura.deposito(f);
        est.textContent = 'Subiendo ' + filas.length + ' equipos de ' + yo.nombres[dep] + '…';
        const r = await pedir('subirDeposito', { dep, filas, fecha: $('a-fecha').value || hoy, archivo: f.name });
        if (!r.ok) throw new Error('No se pudo subir.');
        yo.depositos = r.depositos; yo.cargas = r.cargas; yo.censo = r.censo; yo.contras = r.contras; armarIndice(); pintar();
        est.textContent = 'Listo: ' + yo.nombres[dep] + ' con ' + filas.length + ' equipos.';
        inp.closest('.subida').querySelector('.nota').textContent = 'Hoy: ' + filas.length + ' equipos al ' + fecha(($('a-fecha').value || hoy) + 'T12:00');
      } catch (x) { est.textContent = x.message || 'No se pudo leer el archivo.'; }
      inp.value = '';
    };
  });
}
async function usuarios() {
  try {
    const r = await pedir('usuarios');
    dialogo('Usuarios', '<ul class="usuarios">' + r.usuarios.map((x) => '<li><strong>' + esc(x.nom) + '</strong> (' + esc(x.u) + ') · ' + (x.listo ? 'ya tiene contraseña' + (x.u !== yo.u ? ' <button type="button" class="sec" data-blanq="' + esc(x.u) + '">Blanquear</button>' : '') : 'link para crear la contraseña:<input class="copiable" readonly value="' + esc(x.link) + '">') + '</li>').join('') + '</ul>');
    $('g-cuerpo').querySelectorAll('[data-blanq]').forEach((b) => { b.onclick = async () => { await pedir('blanquear', { u: b.dataset.blanq }); usuarios(); }; });
    $('g-cuerpo').querySelectorAll('input.copiable').forEach((i) => { i.onclick = () => i.select(); });
  } catch (x) { if (x.message) aviso(x.message); }
}

// ---------- Diálogos y avisos ----------
function dialogo(titulo, html) { $('g-titulo').textContent = titulo; $('g-cuerpo').innerHTML = html; if (!$('dialogo').open) $('dialogo').showModal(); }
const cuantas = (n, una, varias) => n + ' ' + (n === 1 ? una : varias);
function confirmar(titulo, html, si, hacer, no, alNo) {
  dialogo(titulo, html + '<div class="acciones"><button type="button" class="sec" id="q-no">' + (no || 'Cancelar') + '</button><button type="button" class="pri" id="q-si">' + si + '</button></div>');
  $('q-no').onclick = () => { $('dialogo').close(); if (alNo) alNo(); };
  $('q-si').onclick = () => { $('dialogo').close(); hacer(); };
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-cerrar]'); if (b) b.closest('dialog').close(); });
let tAviso = 0;
function aviso(t) { const x = $('toast'); x.textContent = t; x.hidden = false; clearTimeout(tAviso); tAviso = setTimeout(() => { x.hidden = true; }, 3500); }

inicio();
