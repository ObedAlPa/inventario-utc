/* ============================================================
   Inventario UT de la Costa - Edificio 3  (PWA)
   ------------------------------------------------------------
   Login con roles -> cache offline (IndexedDB) -> cola de
   sincronizacion -> escaneo de codigos -> etiquetas ->
   prestamos -> reportes.
   ============================================================ */

/* ================= ESTADO ================= */
const S = {
  usuario: null,
  vista: 'inicio',
  arg: null,
  datos: {},
  // escaneo
  sesion: { aulaActiva: null, cve_auditoria: null, escaneados: [], ultimo: null },
  // etiquetas
  etq: { aula: 'todas', busq: '', preset: 'carta24', sel: new Set(),
         campos: { nombre: true, aula: true, articulo: false, serie: false, codigotexto: true },
         ancho: 60, alto: 30, cols: 3, page: '' },
  // prestamos
  prestFiltro: 'vigentes',
  // inventario
  buscarBienes: '',
  conteoAula: 'todas'
};

const NAV_ITEMS = [
  { id: 'inicio',     icon: '\u{1F4CA}', nombre: 'Inicio' },
  { id: 'inventario', icon: '\u{1F4E6}', nombre: 'Inventario' },
  { id: 'escanear',   icon: '\u{1F4F7}', nombre: 'Escanear' },
  { id: 'etiquetas',  icon: '\u{1F3F7}', nombre: 'Etiquetas' },
  { id: 'prestamos',  icon: '\u{1F91D}', nombre: 'Préstamos' },
  { id: 'reportes',   icon: '\u{1F4C8}', nombre: 'Reportes' }
];

const NAV_POR_ROL = {
  Administrador: ['inicio', 'inventario', 'escanear', 'etiquetas', 'prestamos', 'reportes'],
  Director:      ['inicio', 'inventario', 'prestamos', 'reportes'],
  Profesor:      ['inicio', 'inventario', 'escanear', 'etiquetas', 'prestamos', 'reportes'],
  Estudiante:    ['inicio', 'inventario', 'reportes']
};

/* ================= UTILIDADES ================= */
const $ = (s) => document.querySelector(s);

function esc(x) {
  return String(x === null || x === undefined ? '' : x)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function filas(tabla) { return S.datos[tabla] || []; }

function mapaDe(tabla, campo) {
  const m = {};
  for (const f of filas(tabla)) m[f[campo]] = f;
  return m;
}

let _toastTimer = null;
function toast(msg, tipo) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast ' + (tipo || '');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => t.classList.add('oculto'), 3200);
}

function mostrarModal(html) {
  $('#modal-caja').innerHTML = html;
  $('#modal').classList.remove('oculto');
}
function cerrarModal() {
  $('#modal').classList.add('oculto');
  $('#modal-caja').innerHTML = '';
}

function fechaCorta(iso) {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  return m ? m[3] + '/' + m[2] + '/' + m[1] : String(iso);
}
function horaCorta(iso) {
  if (!iso) return '';
  const m = /T(\d{2}:\d{2})/.exec(String(iso));
  return m ? m[1] : '';
}
function fechaHora(iso) {
  if (!iso) return '—';
  const f = fechaCorta(iso), h = horaCorta(iso);
  return h ? f + ' ' + h : f;
}
function hoyISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function ahoraISO() { return new Date().toISOString().slice(0, 19); }

function nombrePersona(p) {
  if (!p) return '—';
  return [p.nombre, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(' ');
}

function aulaInfo(cve) {
  const a = mapaDe('aula', 'cve_aula')[cve];
  if (!a) return null;
  const e = mapaDe('edificio', 'cve_edificio')[a.cve_edificio];
  const t = mapaDe('tipo_aula', 'cve_tipo_aula')[a.cve_tipo_aula];
  return Object.assign({}, a, {
    edificio_nombre: e ? e.nombre : '',
    tipo_nombre: t ? t.nombre : ''
  });
}

function estadoClase(est) { return 'est-' + String(est || '').toLowerCase().replace(/[^a-z_]/g, ''); }

function badgeEstadoFisico(e) {
  const c = e === 'bueno' ? 'est-bueno' : e === 'regular' ? 'est-regular' : 'est-danado';
  return '<span class="estado ' + c + '">' + esc(e || '—') + '</span>';
}
function badgeEstadoPrestamo(e) {
  return '<span class="estado ' + estadoClase(e) + '">' + esc(e || '—') + '</span>';
}

function puedeEscribir() {
  return S.usuario && (S.usuario.rol === 'Administrador' || S.usuario.rol === 'Profesor');
}
function vistaPermitida(v) {
  if (v === 'aula') v = 'inventario';
  const rol = (S.usuario && S.usuario.rol) || 'Estudiante';
  return (NAV_POR_ROL[rol] || ['inicio']).includes(v);
}

function pintarBarcode(idOEl, texto, opts) {
  const el = typeof idOEl === 'string' ? document.getElementById(idOEl) : idOEl;
  if (!el) return;
  try {
    JsBarcode(el, String(texto || ''), Object.assign({
      format: 'CODE128', width: 2, height: 55, fontSize: 15,
      margin: 4, font: 'Consolas, monospace'
    }, opts || {}));
  } catch (e) { /* codigo invalido */ }
}

function fotoBienUrl(bien) { return bien && (bien._foto_local || bien.foto || bien.foto_url) || ''; }

function fotoBienHTML(bien, clase) {
  const url = fotoBienUrl(bien);
  return url ? '<img class="' + (clase || 'foto-bien') + '" src="' + esc(url) + '" alt="Foto de ' + esc(bien.nombre) + '" loading="lazy">' : '';
}

function blobComoDataURL(blob) {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(lector.result);
    lector.onerror = () => rechazar(new Error('No se pudo preparar la vista previa de la foto'));
    lector.readAsDataURL(blob);
  });
}

async function prepararFotoSeleccionada(inputId) {
  const input = document.getElementById(inputId);
  const archivo = input && input.files && input.files[0];
  if (!archivo) return {};
  if (!archivo.type || !archivo.type.startsWith('image/')) throw new Error('Selecciona un archivo de imagen');

  let bitmap;
  try { bitmap = await createImageBitmap(archivo); }
  catch (_) { throw new Error('No se pudo leer la imagen. Prueba con JPG, PNG o WebP'); }
  const maxLado = 960;
  const escala = Math.min(1, maxLado / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * escala));
  canvas.height = Math.max(1, Math.round(bitmap.height * escala));
  const contexto = canvas.getContext('2d');
  if (!contexto) throw new Error('Este navegador no puede procesar la foto');
  contexto.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (bitmap.close) bitmap.close();

  const fotoBlob = await new Promise((resolver) => canvas.toBlob(resolver, 'image/jpeg', 0.68));
  if (!fotoBlob) throw new Error('No se pudo comprimir la foto');
  if (fotoBlob.size > 2 * 1024 * 1024) throw new Error('La foto comprimida supera el limite de 2 MB');
  return {
    foto: await blobComoDataURL(fotoBlob),
    foto_mime: 'image/jpeg'
  };
}

/* ================= CHIPS DE ESTADO ================= */
function actualizarChip() {
  const chip = $('#chip-conexion');
  if (navigator.onLine) {
    chip.className = 'chip chip-online';
    chip.textContent = 'En línea';
  } else {
    chip.className = 'chip chip-offline';
    chip.textContent = 'Sin conexión';
  }
  actualizarChipPendientes();
}

async function onOnline() {
  actualizarChip();
  await intentarSincronizar(true);
}

function onOffline() {
  actualizarChip();
  toast('Sin conexión: la app sigue funcionando con los datos en caché');
}

let _syncEnCurso = false;
let _syncReintento = null;
let _syncIntentos = 0;

function errorTemporalDeRed(error) {
  return !!(error && (error.red || !error.status || error.status === 408 ||
    error.status === 429 || error.status >= 500));
}

function programarReintentoSync() {
  if (_syncReintento) clearTimeout(_syncReintento);
  const espera = Math.min(30000, 2000 * Math.pow(2, Math.min(_syncIntentos++, 4)));
  _syncReintento = setTimeout(() => intentarSincronizar(true), espera);
}

async function intentarSincronizar(silencioso) {
  if (_syncEnCurso || !navigator.onLine) return;
  _syncEnCurso = true;
  try {
    const pendientes = await colaPendiente();
    if (!pendientes.length) {
      _syncIntentos = 0;
      if (_syncReintento) clearTimeout(_syncReintento);
      _syncReintento = null;
      return;
    }
    const resultado = await sincronizar();
    const restantes = await colaPendiente();
    if (!restantes.length) {
      _syncIntentos = 0;
      if (_syncReintento) clearTimeout(_syncReintento);
      _syncReintento = null;
      if (resultado.errorRefresco) {
        const ajuste = resultado.codigosAjustados && resultado.codigosAjustados.length
          ? ' Codigo actualizado: ' + resultado.codigosAjustados.map((x) => x.codigo).join(', ') + '.' : '';
        toast('Las operaciones se guardaron en Supabase, pero fallo la actualizacion local: ' + resultado.errorRefresco + ajuste, 'error');
      } else if (resultado.codigosAjustados && resultado.codigosAjustados.length) {
        toast('Sincronizado. Codigo duplicado reemplazado por: ' + resultado.codigosAjustados.map((x) => x.codigo).join(', '), 'exito');
      } else if (!silencioso) {
        toast(resultado.enviadas + ' operacion(es) sincronizada(s) con Supabase', 'exito');
      }
    } else if (navigator.onLine) {
      programarReintentoSync();
    }
  } catch (error) {
    if (errorTemporalDeRed(error) && navigator.onLine) {
      programarReintentoSync();
      if (!silencioso) toast('Supabase aun no responde. Reintentare el envio automaticamente.', 'error');
    } else {
      toast('No se sincronizo; sigue pendiente: ' + error.message, 'error');
    }
  } finally {
    _syncEnCurso = false;
    actualizarChipPendientes();
  }
}

/* ================= LOGIN ================= */
async function hacerLogin(e) {
  e.preventDefault();
  const btn = $('#btn-entrar');
  const err = $('#login-error');
  const usuario = $('#login-usuario').value.trim();
  const clave = $('#login-clave').value;
  btn.disabled = true;
  btn.textContent = 'Entrando…';
  err.classList.add('oculto');

  try {
    const filasRpc = await sbRpc('iniciar_sesion', { p_usuario: usuario, p_clave: clave });
    if (!filasRpc || !filasRpc.length) {
      err.textContent = 'Usuario o contraseña incorrectos.';
      err.classList.remove('oculto');
      return;
    }
    S.usuario = filasRpc[0];
    guardarSesion(S.usuario);
    await prepararApp();
    location.hash = '#/inicio';
    router();
    toast('Bienvenido(a), ' + S.usuario.nombre, 'exito');
  } catch (e2) {
    err.textContent = (e2.red || String(e2.message).includes('Failed'))
      ? 'Sin conexión con el servidor. Revisa tu red para iniciar sesión.'
      : 'Error al iniciar sesión: ' + e2.message;
    err.classList.remove('oculto');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Entrar';
  }
}

function salir() {
  cerrarSesion();
  S.usuario = null;
  $('#app-principal').classList.add('oculto');
  $('#pantalla-login').classList.remove('oculto');
}

/*
  Elimina de la cache cualquier fila corrupta (por ejemplo los
  arreglos que pudo dejar una version anterior) conservando las
  filas temporales creadas sin conexion (_pendiente).
*/
function sanitizarDatos() {
  const llavePrimaria = {
    prestamos: 'cve_prestamo', aula: 'cve_aula', bienes: 'cve_bien',
    auditorias: 'cve_auditoria', auditoria_detalle: 'cve_auditoria_det',
    bitacora_movimientos: 'cve_movimiento', persona: 'cve_persona',
    articulos: 'cve_articulo', usuarios: 'cve_usuario', edificio: 'cve_edificio'
  };
  for (const t of Object.keys(llavePrimaria)) {
    const arr = S.datos[t];
    if (!Array.isArray(arr)) continue;
    S.datos[t] = arr.filter((r) => r && !Array.isArray(r) && (
      (r[llavePrimaria[t]] !== undefined && r[llavePrimaria[t]] !== null) ||
      r._pendiente === true));
  }
}

/* ================= CARGA DE DATOS ================= */
async function prepararApp() {
  $('#pantalla-login').classList.add('oculto');
  $('#app-principal').classList.remove('oculto');
  // En Safari/Chrome móvil evita que el navegador descarte la caché local.
  solicitarAlmacenamientoPersistente();
  $('#usuario-actual').innerHTML = '<b>' + esc(S.usuario.nombre) + '</b> · ' + esc(S.usuario.rol);
  actualizarChip();

  // 1) pintar desde la cache al instante
  for (const t of TODAS) S.datos[t] = await leerTabla(t) || [];
  sanitizarDatos();

  const vacia = !filas('aula').length;
  if (vacia && !navigator.onLine) {
    toast('Sin datos en caché y sin conexión. Necesitas internet la primera vez.', 'error');
    return;
  }
  render();

  // 2) si hay red, actualizar en segundo plano
  if (navigator.onLine) await actualizarDatos();
}

/*
  Actualiza todos los datos desde el servidor y vuelve a pintar.
  Si alguna tabla falla, igualmente muestra lo que si llego
  (la cache local se usa como respaldo).
*/
async function actualizarDatos(silencioso) {
  let err = null;
  if (navigator.onLine) {
    try { await refrescarServidor(TODAS); } catch (e) { err = e; }
  }
  for (const t of TODAS) S.datos[t] = await leerTabla(t) || S.datos[t];
  render();
  if (err && !silencioso) {
    toast('Algunos datos no se pudieron actualizar: ' + String(err.message).slice(0, 90), 'error');
  }
  return err;
}

/* ================= NAVEGACION ================= */
function pintarNav() {
  const rol = (S.usuario && S.usuario.rol) || '';
  const permitidas = NAV_POR_ROL[rol] || ['inicio'];
  $('#nav-principal').innerHTML = NAV_ITEMS
    .filter((n) => permitidas.includes(n.id))
    .map((n) => '<button class="nav-btn' + (S.vista === n.id || (S.vista === 'aula' && n.id === 'inventario') ? ' activo' : '') +
      '" data-accion="ir" data-vista="' + n.id + '" type="button">' + n.icon + ' ' + n.nombre + '</button>')
    .join('');
}

function ir(vista, arg) {
  location.hash = '#/' + vista + (arg ? '/' + arg : '');
}

function router() {
  if (!S.usuario) return;
  const partes = (location.hash || '#/inicio').replace(/^#\/?/, '').split('/');
  let vista = partes[0] || 'inicio';
  const arg = partes[1] || null;
  if (!vistaPermitida(vista)) {
    toast('Tu rol no tiene acceso a esa sección', 'error');
    vista = 'inicio';
  }
  S.vista = vista;
  S.arg = arg;
  pintarNav();
  render();
}

function render() {
  const c = $('#contenido');
  if (!c) return;
  switch (S.vista) {
    case 'inicio':     c.innerHTML = vistaInicio();     postInicio(); break;
    case 'inventario': c.innerHTML = vistaInventario(); break;
    case 'aula':       c.innerHTML = vistaAula(S.arg);  postAula(); break;
    case 'escanear':   c.innerHTML = vistaEscanear();   postEscanear(); break;
    case 'etiquetas':  c.innerHTML = vistaEtiquetas();  postEtiquetas(); break;
    case 'prestamos':  c.innerHTML = vistaPrestamos();  break;
    case 'reportes':   c.innerHTML = vistaReportes();   break;
    default:           c.innerHTML = vistaInicio();     postInicio();
  }
}

/* ================= VISTA: INICIO ================= */
function vistaInicio() {
  const bienes = filas('bienes');
  const aulas = filas('aula');
  const prestamos = filas('prestamos');
  const activos = prestamos.filter((p) => p.estado_prestamo === 'aprobado' || p.estado_prestamo === 'por_devolver');
  const vencidos = prestamos.filter((p) =>
    p.fecha_devolucion_pactada && !p.fecha_devolucion_real &&
    new Date(p.fecha_devolucion_pactada) < new Date() &&
    p.estado_prestamo !== 'devuelto');
  const desub = filas('auditoria_detalle').filter((d) => d.estado_encontrado === 'Desubicado');
  const resumen = filas('v_resumen_aula');
  const bitacora = filas('bitacora_movimientos').slice().sort((a, b) =>
    String(b.fecha_movimiento).localeCompare(String(a.fecha_movimiento))).slice(0, 5);
  const mapaBienes = mapaDe('bienes', 'cve_bien');

  return `
    <h2 class="vista-titulo">Inicio · Edificio 3</h2>
    <div class="grid-resumen">
      <div class="card-dato azul"><div class="valor">${bienes.length}</div><div class="etiqueta">Bienes en inventario</div></div>
      <div class="card-dato azul"><div class="valor">${aulas.length}</div><div class="etiqueta">Aulas registradas</div></div>
      <div class="card-dato naranja"><div class="valor">${activos.length}</div><div class="etiqueta">Préstamos activos</div></div>
      <div class="card-dato rojo"><div class="valor">${vencidos.length}</div><div class="etiqueta">Préstamos vencidos</div></div>
      <div class="card-dato rojo"><div class="valor">${desub.length}</div><div class="etiqueta">Desubicaciones registradas</div></div>
      <div class="card-dato verde"><div class="valor" id="dato-pendientes">…</div><div class="etiqueta">Operaciones por sincronizar</div></div>
    </div>

    <div class="tarjeta">
      <h3>Resumen por aula</h3>
      <div class="tabla-cont">
        <table class="datos">
          <thead><tr><th>Aula</th><th>Tipo</th><th class="num">Capacidad</th><th class="num">Bienes</th><th class="num">Prestados</th><th class="num">Dañados</th></tr></thead>
          <tbody>
            ${resumen.length ? resumen.map((r) => `
              <tr>
                <td><b>${esc(r.aula)}</b></td>
                <td>${esc(r.tipo_aula)}</td>
                <td class="num">${r.capacidad ?? '—'}</td>
                <td class="num">${r.total_bienes}</td>
                <td class="num">${r.prestados}</td>
                <td class="num">${r.danados}</td>
              </tr>`).join('') : '<tr><td colspan="6" class="vacio">Sin datos todavía</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <div class="tarjeta">
      <h3>Últimos movimientos de bitácora</h3>
      <div class="tabla-cont">
        <table class="datos">
          <thead><tr><th>Fecha</th><th>Bien</th><th>Motivo</th><th>Observación</th></tr></thead>
          <tbody>
            ${bitacora.length ? bitacora.map((b) => {
              const bien = mapaBienes[b.cve_bien];
              const motivo = mapaDe('motivo_de_movimiento', 'cve_motivo')[b.cve_motivo];
              return `<tr>
                <td>${fechaHora(b.fecha_movimiento)}</td>
                <td>${esc(bien ? bien.nombre : '#' + b.cve_bien)}</td>
                <td>${esc(motivo ? motivo.nombre_motivo : '—')}</td>
                <td class="muted">${esc(b.observaciones || '')}</td>
              </tr>`;
            }).join('') : '<tr><td colspan="4" class="vacio">Sin movimientos</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
}

async function postInicio() {
  const el = document.getElementById('dato-pendientes');
  if (el) {
    const ops = await colaPendiente();
    el.textContent = ops.length;
  }
}

/* ================= VISTA: INVENTARIO ================= */
function vistaInventario() {
  const aulas = filas('aula');
  const mapaTipo = mapaDe('tipo_aula', 'cve_tipo_aula');
  const conteo = {};
  for (const b of filas('bienes')) conteo[b.cve_aula] = (conteo[b.cve_aula] || 0) + 1;

  return `
    <div class="fila-sup">
      <h2 class="vista-titulo" style="margin:0">Inventario por aula</h2>
      ${puedeEscribir() ? '<button class="btn btn-primario" data-accion="nueva-aula" type="button">+ Nueva aula</button>' : ''}
    </div>
    <p class="muted">Selecciona un aula para ver y dar de alta sus bienes.</p>
    <div class="lista-items">
      ${aulas.map((a) => {
        const t = mapaTipo[a.cve_tipo_aula];
        return `<div class="item-fila" data-accion="abrir-aula" data-id="${a.cve_aula}">
          <div>
            <div class="nombre">${esc(a.nombre)}</div>
            <div class="sub">${esc(t ? t.nombre : '—')} · ${a.capacidad ?? '—'} lugares · <span class="mono">${esc(a.codigo_barras || '')}</span></div>
          </div>
          <div class="derecha"><span class="badge-cont">${conteo[a.cve_aula] || 0}</span></div>
        </div>`;
      }).join('') || '<div class="vacio">No hay aulas registradas</div>'}
    </div>`;
}

/* ================= VISTA: DETALLE DE AULA ================= */
function vistaAula(id) {
  const info = aulaInfo(Number(id));
  if (!info) return '<div class="vacio">Aula no encontrada <button class="btn btn-mini" data-accion="ir" data-vista="inventario">Volver</button></div>';

  const todas = filas('bienes').filter((b) => b.cve_aula === info.cve_aula);
  const q = S.buscarBienes.toLowerCase();
  const lista = q ? todas.filter((b) =>
    String(b.nombre).toLowerCase().includes(q) ||
    String(b.codigo_barras || '').toLowerCase().includes(q) ||
    String(b.no_serie || '').toLowerCase().includes(q)) : todas;

  return `
    <div class="fila-sup">
      <h2 class="vista-titulo" style="margin:0">${esc(info.nombre)}</h2>
      <div class="acciones" style="margin:0">
        <button class="btn" data-accion="ir" data-vista="inventario">← Volver</button>
        <button class="btn btn-primario" data-accion="verificar-en-aula" data-id="${info.cve_aula}" type="button">📷 Verificar en este aula</button>
        ${puedeEscribir() ? `<button class="btn" data-accion="editar-aula" data-id="${info.cve_aula}" type="button">Editar aula</button>
        <button class="btn btn-exito" data-accion="alta-bien" data-id="${info.cve_aula}" type="button">+ Alta de bien</button>` : ''}
      </div>
    </div>

    <div class="tarjeta">
      <div class="form-grid">
        <div class="campo"><span>Tipo</span><b>${esc(info.tipo_nombre || '—')}</b></div>
        <div class="campo"><span>Capacidad</span><b>${info.capacidad ?? '—'}</b></div>
        <div class="campo"><span>Edificio</span><b>${esc(info.edificio_nombre || '—')}</b></div>
        <div class="campo"><span>Código de barras del aula</span><b class="mono">${esc(info.codigo_barras || '—')}</b></div>
      </div>
      <svg id="barcode-aula" style="margin-top:10px"></svg>
    </div>

    <div class="tarjeta">
      <div class="fila-sup">
        <h3 style="margin:0">Bienes (${todas.length})</h3>
        <input id="buscar-bien" data-accion="buscar-bien" placeholder="Buscar por nombre, código o serie…"
               value="${esc(S.buscarBienes)}" style="background:var(--panel2);color:var(--texto);border:1px solid var(--borde);border-radius:8px;padding:8px 11px;min-width:250px">
      </div>
      <div class="tabla-cont" id="lista-bienes">${tablaBienes(lista)}</div>
    </div>`;
}

function tablaBienes(lista) {
  if (!lista.length) return '<div class="vacio">Sin bienes que coincidan</div>';
  return `<table class="datos">
    <thead><tr><th>Bien</th><th>Código</th><th>Artículo</th><th>Estado físico</th><th>Préstamo</th><th></th></tr></thead>
    <tbody>
      ${lista.map((b) => {
        const art = mapaDe('articulos', 'cve_articulo')[b.cve_articulo];
        const modelo = b.cve_modelo ? mapaDe('modelos', 'cve_modelo')[b.cve_modelo] : null;
        return `<tr>
          <td><div class="bien-celda">${fotoBienHTML(b, 'foto-bien-mini') || fotoBienHTML(art, 'foto-bien-mini') || fotoBienHTML(modelo, 'foto-bien-mini')}<div><b>${esc(b.nombre)}</b>${b.no_serie ? `<br><span class="muted mono">${esc(b.no_serie)}</span>` : ''}</div></div></td>
          <td class="mono">${esc(b.codigo_barras || '—')}</td>
          <td class="muted">${esc(art ? art.nombre : '—')}</td>
        ${modelo ? `<div class="campo"><span>Modelo</span><b>${esc(modelo.nombre_modelo || "")}</b>${fotoBienHTML(modelo, "foto-bien-mini")}</div>` : ""}
          <td>${badgeEstadoFisico(b.estado_fisico)}${b._pendiente ? ' <span class="estado est-pendiente">pendiente sync</span>' : ''}</td>
          <td>${badgeEstadoPrestamo(b.estado_prestamo)}</td>
          <td class="center"><button class="btn btn-mini" data-accion="bien-detalle" data-id="${b.cve_bien || ''}" data-temp="${b._clave_temp || ''}" type="button">Ver</button></td>
        </tr>`;
      }).join('')}
    </tbody></table>`;
}

function postAula() {
  const info = aulaInfo(Number(S.arg));
  if (info && info.codigo_barras) pintarBarcode('barcode-aula', info.codigo_barras, { height: 42, fontSize: 13 });
  const inp = document.getElementById('buscar-bien');
  if (inp && S.buscarBienes) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
}

/* ================= VISTA: ESCANEAR / VERIFICAR ================= */
function vistaEscanear() {
  const sesion = S.sesion;
  const aula = sesion.aulaActiva ? aulaInfo(sesion.aulaActiva) : null;
  const ok = sesion.escaneados.filter((e) => e.ok).length;
  const malo = sesion.escaneados.length - ok;

  let panelResultado = '<div class="resultado-escaneo info" style="display:block">' +
    '<div class="grande">Escanea el código del aula para empezar</div>' +
    '<div class="detalle">Primero el código de barras del aula (ej. E3-A-001) y después los códigos de los bienes.</div></div>';
  const u = sesion.ultimo;
  if (u) {
    panelResultado = `<div class="resultado-escaneo ${u.tipo}">` +
      `<div class="grande">${u.titulo}</div><div class="detalle">${u.detalle}</div>` +
      (u.accion || '') + '</div>';
  }

  return `
    <h2 class="vista-titulo">Verificación con lector de códigos</h2>

    <div class="caja-escaneo">
      <h3>${aula ? 'Aula activa: ' + esc(aula.nombre) : 'Paso 1: escanea el código del AULA'}</h3>
      <input id="campo-escaneo" autocomplete="off" spellcheck="false"
             placeholder="${aula ? 'E3-B-0001' : 'E3-A-001'}">
      <div class="pista">Apunta el lector y dispara; o escribe el código y presiona Enter. Sin conexión también funciona.</div>
    </div>

    ${panelResultado}

    ${aula ? `
      <div class="stats-escaneo">
        <div class="stat-esc"><div class="n">${sesion.escaneados.length}</div><div class="l">Escaneados</div></div>
        <div class="stat-esc ok"><div class="n">${ok}</div><div class="l">Correctos</div></div>
        <div class="stat-esc malo"><div class="n">${malo}</div><div class="l">Desubicados</div></div>
      </div>
      <div class="acciones">
        <button class="btn" data-accion="registrar-faltantes" type="button">Registrar faltantes del aula</button>
        <button class="btn btn-peligro" data-accion="terminar-verificacion" type="button">Terminar verificación</button>
      </div>
      <h3 class="section">Escaneados en esta sesión</h3>
      <div class="lista-escaneados" id="lista-escaneados">
        ${sesion.escaneados.slice().reverse().map((e) => `
          <div class="fila-esc ${e.ok ? '' : 'malo'}">
            <div><b>${esc(e.nombre)}</b><br><span class="muted mono">${esc(e.codigo)}</span></div>
            <div class="muted" style="text-align:right">${e.ok ? 'Ubicación correcta' : 'Registrado en ' + esc(e.aulaOrigen)}</div>
          </div>`).join('') || '<div class="vacio">Aún no escaneas bienes en este aula</div>'}
      </div>` : ''}`;
}

function postEscanear() {
  enfocarEscaneo();
}

/* ---- lógica de escaneo ---- */
async function crearAuditoria() {
  const aula = aulaInfo(S.sesion.aulaActiva);
  const op = {
    tabla: 'auditorias', metodo: 'POST',
    datos: {
      fecha_auditoria: hoyISO(),
      cve_auditor: S.usuario.cve_persona,
      observaciones_generales: 'Verificación desde PWA · ' + (aula ? aula.nombre : '')
    },
    resultado: 'cve_auditoria', clave_res: 'sesion_actual'
  };
  const r = await escribir(op);
  if (!r.enCola && r.fila) S.sesion.cve_auditoria = r.fila.cve_auditoria;
}

async function registrarDetalle(cveBien, encontrado, estado, obs) {
  const datos = { cve_bien: cveBien, encontrado: encontrado, estado_encontrado: estado, observaciones_evidencia: obs };
  const op = { tabla: 'auditoria_detalle', metodo: 'POST', datos: datos };
  if (S.sesion.cve_auditoria) datos.cve_auditoria = S.sesion.cve_auditoria;
  else op.dep = { campo: 'cve_auditoria', clave: 'sesion_actual' };
  await escribir(op);
}

async function procesarCodigo(codigo) {
  codigo = String(codigo).trim();
  if (!codigo) return;

  // ¿es codigo de aula?
  const mapaAulas = mapaDe('aula', 'codigo_barras');
  const mapaAulasQR = mapaDe('aula', 'codigo_qr');
  const aula = mapaAulas[codigo] || mapaAulasQR[codigo];

  if (aula) {
    if (S.sesion.aulaActiva !== aula.cve_aula) {
      S.sesion.aulaActiva = aula.cve_aula;
      S.sesion.cve_auditoria = null;
      S.sesion.escaneados = [];
      try { await crearAuditoria(); } catch (e) { toast('No se pudo crear la auditoría: ' + e.message, 'error'); }
      S.sesion.ultimo = {
        tipo: 'info',
        titulo: 'Aula activa: ' + aula.nombre,
        detalle: 'Ahora escanea los códigos de los bienes de este aula. Cada escaneo queda registrado como verificación.'
      };
      toast('Aula activa: ' + aula.nombre, 'exito');
    } else {
      S.sesion.ultimo = { tipo: 'info', titulo: 'Ya estás en ' + aula.nombre, detalle: 'Escanea los bienes.' };
    }
    render();
    return;
  }

  // ¿es codigo de bien?
  const mapaBienesCod = mapaDe('bienes', 'codigo_barras');
  const bien = mapaBienesCod[codigo];
  if (!bien) {
    S.sesion.ultimo = { tipo: 'malo', titulo: 'Código no encontrado', detalle: 'No existe ningún bien ni aula con el código “' + codigo + '”.' };
    render();
    return;
  }

  if (!S.sesion.aulaActiva) {
    S.sesion.ultimo = { tipo: 'info', titulo: 'Primero escanea el AULA', detalle: 'El bien ' + bien.nombre + ' espera a que indiques en qué aula estás verificando.' };
    render();
    return;
  }

  if (S.sesion.escaneados.some((e) => e.cve_bien === bien.cve_bien)) {
    S.sesion.ultimo = { tipo: 'info', titulo: 'Ya escaneado', detalle: bien.nombre + ' ya se registró en esta sesión.' };
    render();
    return;
  }

  const aulaPropia = aulaInfo(bien.cve_aula);
  const aulaActiva = aulaInfo(S.sesion.aulaActiva);
  const coincide = bien.cve_aula === S.sesion.aulaActiva;

  try {
    if (coincide) {
      await registrarDetalle(bien.cve_bien, true, bien.estado_fisico || 'bueno', 'Ubicación correcta según código de barras');
      S.sesion.ultimo = { tipo: 'ok', titulo: '✓ Ubicación correcta', detalle: bien.nombre + ' pertenece a ' + aulaActiva.nombre + '.' };
    } else {
      await registrarDetalle(bien.cve_bien, true, 'Desubicado',
        'Encontrado en ' + aulaActiva.nombre + '; registrado en ' + (aulaPropia ? aulaPropia.nombre : 'otro aula'));
      S.sesion.ultimo = {
        tipo: 'malo',
        titulo: '✗ Desubicado: ' + bien.nombre,
        detalle: 'Está en ' + aulaActiva.nombre + ' pero registrado en ' + (aulaPropia ? aulaPropia.nombre : '—') + '.',
        accion: puedeEscribir()
          ? `<div class="acciones"><button class="btn btn-peligro" data-accion="esc-reubicar" data-id="${bien.cve_bien}" type="button">Mover registro a ${esc(aulaActiva.nombre)}</button></div>`
          : ''
      };
    }
    S.sesion.escaneados.push({
      cve_bien: bien.cve_bien, nombre: bien.nombre, codigo: bien.codigo_barras,
      ok: coincide, aulaOrigen: aulaPropia ? aulaPropia.nombre : '—'
    });
  } catch (e) {
    toast('Error al registrar: ' + e.message, 'error');
  }
  render();
}

async function escReubicar(cveBien) {
  try {
    const bien = mapaDe('bienes', 'cve_bien')[cveBien];
    const aulaNueva = S.sesion.aulaActiva;
    await escribir({ tabla: 'bienes', metodo: 'PATCH', filtro: 'cve_bien=eq.' + cveBien, datos: { cve_aula: aulaNueva } });
    const motivo = filas('motivo_de_movimiento').find((m) => m.nombre_motivo === 'Cambio Aula');
    await escribir({
      tabla: 'bitacora_movimientos', metodo: 'POST',
      datos: {
        cve_bien: cveBien,
        cve_motivo: motivo ? motivo.cve_motivo : null,
        cve_persona_accion: S.usuario.cve_persona,
        fecha_movimiento: ahoraISO(),
        observaciones: 'Reubicado desde la PWA a ' + (aulaInfo(aulaNueva) || {}).nombre
      }
    });
    // escribir() ya dejo la reubicacion y la bitacora en la cache local
    S.sesion.ultimo = { tipo: 'ok', titulo: 'Registro actualizado', detalle: (bien ? bien.nombre : 'El bien') + ' ahora está registrado en ' + (aulaInfo(aulaNueva) || {}).nombre + '.' };
    toast('Bien reubicado y registrado en bitácora', 'exito');
    render();
  } catch (e) {
    toast('No se pudo reubicar: ' + e.message, 'error');
  }
}

async function registrarFaltantes() {
  const aulaActiva = S.sesion.aulaActiva;
  if (!aulaActiva) return;
  const escaneados = new Set(S.sesion.escaneados.map((e) => e.cve_bien));
  const faltantes = filas('bienes').filter((b) => b.cve_aula === aulaActiva && !escaneados.has(b.cve_bien));
  if (!faltantes.length) { toast('No hay bienes faltantes: escaneaste todo', 'exito'); return; }
  try {
    for (const b of faltantes) {
      await registrarDetalle(b.cve_bien, false, 'No encontrado', 'No apareció durante la verificación del aula');
    }
    toast(faltantes.length + ' bien(es) registrado(s) como faltantes', 'exito');
    S.sesion.ultimo = { tipo: 'info', titulo: faltantes.length + ' faltante(s) registrado(s)', detalle: 'Quedaron marcados como “No encontrado” en la auditoría.' };
    render();
  } catch (e) {
    toast('Error: ' + e.message, 'error');
  }
}

function terminarVerificacion() {
  const aula = aulaInfo(S.sesion.aulaActiva);
  const total = S.sesion.escaneados.length;
  const ok = S.sesion.escaneados.filter((e) => e.ok).length;
  S.sesion = { aulaActiva: null, cve_auditoria: null, escaneados: [], ultimo: null };
  toast('Verificación de ' + (aula ? aula.nombre : '') + ' terminada: ' + ok + '/' + total + ' correctos', 'exito');
  render();
}

/* ================= VISTA: ETIQUETAS ================= */
function bienesFiltradosEtiquetas() {
  const q = S.etq.busq.toLowerCase();
  return filas('bienes').filter((b) => {
    if (S.etq.aula !== 'todas' && b.cve_aula !== Number(S.etq.aula)) return false;
    if (q && !String(b.nombre).toLowerCase().includes(q) && !String(b.codigo_barras || '').toLowerCase().includes(q)) return false;
    return true;
  });
}

function vistaEtiquetas() {
  const lista = bienesFiltradosEtiquetas();
  const aulas = filas('aula');
  const preset = PRESIONES_ETIQUETA.find((p) => p.id === S.etq.preset) || PRESIONES_ETIQUETA[0];

  return `
    <div class="fila-sup">
      <h2 class="vista-titulo" style="margin:0">Etiquetas / stickers con código de barra</h2>
      <button class="btn btn-primario" data-accion="etq-imprimir" type="button" ${S.etq.sel.size ? '' : 'disabled'}>🖨️ Imprimir ${S.etq.sel.size ? '(' + S.etq.sel.size + ')' : ''}</button>
    </div>

    <div class="tarjeta">
      <div class="form-grid">
        <label class="campo"><span>Filtrar por aula</span>
          <select data-accion="etq-aula">
            <option value="todas">Todas las aulas</option>
            ${aulas.map((a) => `<option value="${a.cve_aula}" ${String(S.etq.aula) === String(a.cve_aula) ? 'selected' : ''}>${esc(a.nombre)}</option>`).join('')}
          </select>
        </label>
        <label class="campo"><span>Buscar bien</span>
          <input data-accion="etq-busq" placeholder="nombre o código…" value="${esc(S.etq.busq)}">
        </label>
        <label class="campo"><span>Tamaño de etiqueta</span>
          <select data-accion="etq-preset">
            ${PRESIONES_ETIQUETA.map((p) => `<option value="${p.id}" ${S.etq.preset === p.id ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}
          </select>
        </label>
        ${S.etq.preset === 'personal' ? `
          <label class="campo"><span>Ancho (mm)</span><input type="number" min="20" max="200" data-accion="etq-ancho" value="${S.etq.ancho}"></label>
          <label class="campo"><span>Alto (mm)</span><input type="number" min="10" max="120" data-accion="etq-alto" value="${S.etq.alto}"></label>
          <label class="campo"><span>Columnas</span><input type="number" min="1" max="8" data-accion="etq-cols" value="${S.etq.cols}"></label>` : ''}
      </div>
      <div class="acciones">
        ${CAMPOS_ETIQUETA.map((c) => `
          <label class="check-fila" style="display:inline-flex">
            <input type="checkbox" data-accion="etq-campo" data-campo="${c.id}" ${S.etq.campos[c.id] ? 'checked' : ''}> ${esc(c.nombre)}
          </label>`).join('')}
      </div>
    </div>

    <div class="tarjeta">
      <div class="fila-sup">
        <h3 style="margin:0">Bienes (${lista.length})</h3>
        <div class="acciones" style="margin:0">
          <button class="btn btn-mini" data-accion="etq-todos" type="button">Seleccionar todo</button>
          <button class="btn btn-mini" data-accion="etq-ninguno" type="button">Limpiar</button>
        </div>
      </div>
      <div class="lista-check" id="etq-lista">
        ${lista.slice(0, 300).map((b) => `
          <label class="check-fila">
            <input type="checkbox" data-accion="etq-toggle" data-id="${b.cve_bien}" ${S.etq.sel.has(b.cve_bien) ? 'checked' : ''}>
            <span><b>${esc(b.nombre)}</b> <span class="muted mono">${esc(b.codigo_barras || '')}</span></span>
          </label>`).join('') || '<div class="vacio">Sin resultados</div>'}
        ${lista.length > 300 ? '<div class="muted">…muestra los primeros 300; refina la búsqueda</div>' : ''}
      </div>
    </div>

    <div class="tarjeta">
      <h3>Vista previa · ${S.etq.sel.size} etiqueta(s) · ${esc(preset.nombre)}</h3>
      <div id="preview-etiquetas" class="preview-etiquetas"></div>
    </div>`;
}

function postEtiquetas() {
  const sel = filas('bienes').filter((b) => S.etq.sel.has(b.cve_bien));
  const mapaAulas = {};
  for (const a of filas('aula')) {
    const i = aulaInfo(a.cve_aula);
    mapaAulas[a.cve_aula] = i;
  }
  const preview = document.getElementById('preview-etiquetas');
  if (preview) {
    if (!sel.length) preview.innerHTML = '<div class="vacio" style="color:#6b7280">Marca los bienes para ver sus etiquetas</div>';
    else pintarEtiquetas(preview, sel, S.etq, mapaAulas, mapaDe('articulos', 'cve_articulo'));
  }
}

/* ================= VISTA: PRESTAMOS ================= */
function prestamosFiltrados() {
  const todos = filas('prestamos').slice().sort((a, b) =>
    String(b.fecha_solicitud).localeCompare(String(a.fecha_solicitud)));
  const ahora = new Date();
  const esVencido = (p) => p.fecha_devolucion_pactada && !p.fecha_devolucion_real &&
    p.estado_prestamo !== 'devuelto' && new Date(p.fecha_devolucion_pactada) < ahora;

  switch (S.prestFiltro) {
    case 'pendientes':   return todos.filter((p) => p.estado_prestamo === 'pendiente');
    case 'aprobados':    return todos.filter((p) => p.estado_prestamo === 'aprobado');
    case 'por_devolver': return todos.filter((p) => p.estado_prestamo === 'por_devolver');
    case 'devueltos':    return todos.filter((p) => p.estado_prestamo === 'devuelto');
    case 'vencidos':     return todos.filter(esVencido);
    case 'vigentes':     return todos.filter((p) => p.estado_prestamo !== 'devuelto');
    default:             return todos;
  }
}

function vistaPrestamos() {
  const lista = prestamosFiltrados();
  const mapaBienes = mapaDe('bienes', 'cve_bien');
  const mapaPersonas = mapaDe('persona', 'cve_persona');
  const ahora = new Date();
  const filtros = [
    ['vigentes', 'Vigentes'], ['pendientes', 'Pendientes'], ['aprobados', 'Aprobados'],
    ['por_devolver', 'Por devolver'], ['vencidos', 'Vencidos'], ['devueltos', 'Devueltos'], ['todos', 'Todos']
  ];

  return `
    <div class="fila-sup">
      <h2 class="vista-titulo" style="margin:0">Préstamos de equipos</h2>
      ${puedeEscribir() ? '<button class="btn btn-primario" data-accion="nuevo-prestamo" type="button">+ Nuevo préstamo</button>' : ''}
    </div>

    <div class="chips-filtro" style="margin-bottom:12px">
      ${filtros.map(([id, nom]) => `<button class="chip-filtro ${S.prestFiltro === id ? 'activo' : ''}" data-accion="filtro-prest" data-op="${id}" type="button">${nom}</button>`).join('')}
    </div>

    <div class="tabla-cont">
      <table class="datos">
        <thead><tr>
          <th>Bien</th><th>Solicitante</th><th>Solicitud</th><th>Pactada</th><th>Devolución</th><th>Estado</th><th></th>
        </tr></thead>
        <tbody>
          ${lista.length ? lista.map((p) => {
            const bien = mapaBienes[p.cve_bien];
            const per = mapaPersonas[p.cve_persona_solicita];
            const vencido = p.fecha_devolucion_pactada && !p.fecha_devolucion_real &&
              p.estado_prestamo !== 'devuelto' && new Date(p.fecha_devolucion_pactada) < ahora;
            let acciones = '';
            if (puedeEscribir()) {
              if (p.estado_prestamo === 'pendiente')
                acciones = `<button class="btn btn-mini btn-exito" data-accion="prest-accion" data-op="aprobado" data-id="${p.cve_prestamo || ''}" data-temp="${p._clave_temp || ''}" type="button">Aprobar</button>`;
              else if (p.estado_prestamo === 'aprobado')
                acciones = `<button class="btn btn-mini" data-accion="prest-accion" data-op="por_devolver" data-id="${p.cve_prestamo || ''}" data-temp="${p._clave_temp || ''}" type="button">Marcar por devolver</button>
                            <button class="btn btn-mini btn-exito" data-accion="prest-accion" data-op="devuelto" data-id="${p.cve_prestamo || ''}" data-temp="${p._clave_temp || ''}" type="button">Devolver</button>`;
              else if (p.estado_prestamo === 'por_devolver')
                acciones = `<button class="btn btn-mini btn-exito" data-accion="prest-accion" data-op="devuelto" data-id="${p.cve_prestamo || ''}" data-temp="${p._clave_temp || ''}" type="button">Devolver</button>`;
            }
            return `<tr>
              <td><b>${esc(bien ? bien.nombre : '#' + p.cve_bien)}</b><br><span class="muted mono">${esc(bien && bien.codigo_barras ? bien.codigo_barras : '')}</span></td>
              <td>${esc(nombrePersona(per))}</td>
              <td>${fechaHora(p.fecha_solicitud)}</td>
              <td>${fechaHora(p.fecha_devolucion_pactada)} ${vencido ? '<span class="estado est-vencido">VENCIDO</span>' : ''}</td>
              <td>${p.fecha_devolucion_real ? fechaHora(p.fecha_devolucion_real) : '—'}</td>
              <td>${badgeEstadoPrestamo(p.estado_prestamo)}${p._pendiente ? ' <span class="estado est-pendiente">sync</span>' : ''}</td>
              <td class="center">${acciones}</td>
            </tr>`;
          }).join('') : '<tr><td colspan="7" class="vacio">Sin préstamos en este filtro</td></tr>'}
        </tbody>
      </table>
    </div>`;
}

async function prestamoAccion(id, temp, nuevoEstado) {
  try {
    const datos = { estado_prestamo: nuevoEstado };
    if (nuevoEstado === 'devuelto') datos.fecha_devolucion_real = ahoraISO();
    const op = id
      ? { tabla: 'prestamos', metodo: 'PATCH', filtro: 'cve_prestamo=eq.' + id, datos: datos }
      : null;
    if (!op) { toast('Préstamo aún sin sincronizar: se actualizará al volver la red', 'error'); return; }
    await escribir(op);
    // escribir() ya aplico el cambio en la cache local de prestamos;
    // ademas el trigger del servidor cambia el estado del BIEN, asi que
    // hay que reflejarlo aqui hasta la proxima actualizacion
    if (nuevoEstado === 'aprobado' || nuevoEstado === 'por_devolver' || nuevoEstado === 'devuelto') {
      const prest = filas('prestamos').find((p) => String(p.cve_prestamo) === String(id));
      if (prest) {
        const nuevoEstadoBien = nuevoEstado === 'devuelto' ? 'disponible' : 'prestado';
        const bs = filas('bienes').map((b) => b.cve_bien === prest.cve_bien
          ? Object.assign({}, b, { estado_prestamo: nuevoEstadoBien }) : b);
        await guardarTabla('bienes', bs);
        S.datos.bienes = bs;
      }
    }
    toast('Préstamo ' + (nuevoEstado === 'devuelto' ? 'devuelto' : nuevoEstado) +
      (navigator.onLine ? '' : ' (se sincronizará al volver la red)'), 'exito');
    render();
  } catch (e) {
    toast('No se pudo actualizar: ' + e.message, 'error');
  }
}

function modalNuevoPrestamo() {
  const disponibles = filas('bienes').filter((b) => b.estado_prestamo === 'disponible');
  const personas = filas('persona');
  const porDefecto = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

  mostrarModal(`
    <span class="cerrar-modal" data-accion="cerrar-modal">×</span>
    <h3>Nuevo préstamo</h3>
    <form data-form="nuevo-prestamo">
      <div class="form-grid">
        <label class="campo" style="grid-column:1/-1"><span>Escanea o escribe el código del bien</span>
          <input id="prest-codigo" placeholder="E3-B-0001 (Enter)" autocomplete="off">
        </label>
        <label class="campo" style="grid-column:1/-1"><span>O elige de la lista (solo disponibles)</span>
          <select id="prest-bien" required>
            <option value="">— Selecciona —</option>
            ${disponibles.map((b) => `<option value="${b.cve_bien}">${esc(b.nombre)} · ${esc(b.codigo_barras || '')}</option>`).join('')}
          </select>
        </label>
        <label class="campo"><span>Solicitante</span>
          <select id="prest-persona" required>
            <option value="">— Selecciona —</option>
            ${personas.map((p) => `<option value="${p.cve_persona}">${esc(nombrePersona(p))}</option>`).join('')}
          </select>
        </label>
        <label class="campo"><span>Fecha de devolución pactada</span>
          <input type="date" id="prest-fecha" value="${porDefecto}" required>
        </label>
        <label class="campo" style="grid-column:1/-1"><span>Observaciones</span>
          <textarea id="prest-obs" rows="2" placeholder="Para qué se presta…"></textarea>
        </label>
      </div>
      <div class="acciones">
        <button class="btn btn-primario" type="submit">Registrar préstamo</button>
        <button class="btn" type="button" data-accion="cerrar-modal">Cancelar</button>
      </div>
    </form>`);

  // escanear dentro del modal
  const inp = document.getElementById('prest-codigo');
  inp.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const cod = inp.value.trim();
    inp.value = '';
    const bien = mapaDe('bienes', 'codigo_barras')[cod];
    if (!bien) { toast('No existe bien con código ' + cod, 'error'); return; }
    if (bien.estado_prestamo !== 'disponible') { toast('Ese bien ya está prestado', 'error'); return; }
    const sel = document.getElementById('prest-bien');
    sel.value = String(bien.cve_bien);
    toast('Bien seleccionado: ' + bien.nombre, 'exito');
  });
}

async function guardarPrestamo(e) {
  e.preventDefault();
  const cveBien = document.getElementById('prest-bien').value;
  const cvePersona = document.getElementById('prest-persona').value;
  const fecha = document.getElementById('prest-fecha').value;
  const obs = document.getElementById('prest-obs').value;
  if (!cveBien || !cvePersona || !fecha) { toast('Completa bien, solicitante y fecha', 'error'); return; }

  try {
    await escribir({
      tabla: 'prestamos', metodo: 'POST',
      datos: {
        cve_bien: Number(cveBien),
        cve_persona_solicita: Number(cvePersona),
        fecha_solicitud: ahoraISO(),
        fecha_devolucion_pactada: fecha + 'T23:59:59',
        estado_prestamo: 'pendiente',
        observaciones: obs || null
      },
      resultado: 'cve_prestamo', clave_res: 'ultimo_prestamo'
    });
    // escribir() ya dejo el registro en la cache local (con su id si hay red)
    cerrarModal();
    toast(navigator.onLine ? 'Préstamo registrado (pendiente de aprobación)' : 'Préstamo guardado offline: se enviará al volver la red', 'exito');
    render();
  } catch (e2) {
    toast('No se pudo registrar: ' + e2.message, 'error');
  }
}

/* ================= VISTA: REPORTES ================= */
function vistaReportes() {
  const resumen = filas('v_resumen_aula');
  const conteo = filas('v_conteo_por_aula');
  const vigentes = filas('v_prestamos_vigentes');
  const aulas = filas('aula');
  const conteoFiltrado = S.conteoAula === 'todas' ? conteo : conteo.filter((c) => c.aula === S.conteoAula);

  return `
    <div class="fila-sup">
      <h2 class="vista-titulo" style="margin:0">Reportes</h2>
      <div class="acciones" style="margin:0">
        <button class="btn btn-mini" data-accion="csv" data-tipo="resumen" type="button">⬇ CSV resumen</button>
        <button class="btn btn-mini" data-accion="csv" data-tipo="conteo" type="button">⬇ CSV conteo</button>
        <button class="btn btn-mini" data-accion="csv" data-tipo="prestamos" type="button">⬇ CSV préstamos</button>
      </div>
    </div>

    <div class="tarjeta">
      <h3>Resumen por aula</h3>
      <div class="tabla-cont">
        <table class="datos">
          <thead><tr><th>Aula</th><th>Tipo</th><th class="num">Cap.</th><th class="num">Bienes</th><th class="num">Disp.</th><th class="num">Prest.</th><th class="num">Bueno</th><th class="num">Regular</th><th class="num">Dañado</th></tr></thead>
          <tbody>
            ${resumen.map((r) => `<tr>
              <td><b>${esc(r.aula)}</b></td><td>${esc(r.tipo_aula)}</td>
              <td class="num">${r.capacidad ?? '—'}</td>
              <td class="num">${r.total_bienes}</td><td class="num">${r.disponibles}</td>
              <td class="num">${r.prestados}</td><td class="num">${r.buen_estado}</td>
              <td class="num">${r.estado_regular}</td><td class="num">${r.danados}</td>
            </tr>`).join('') || '<tr><td colspan="9" class="vacio">Sin datos</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <div class="tarjeta">
      <div class="fila-sup">
        <h3 style="margin:0">Conteo por artículo (¿cuántas sillas hay en cada aula?)</h3>
        <select data-accion="conteo-aula" style="background:var(--panel2);color:var(--texto);border:1px solid var(--borde);border-radius:8px;padding:8px 11px">
          <option value="todas">Todas las aulas</option>
          ${aulas.map((a) => `<option value="${esc(a.nombre)}" ${S.conteoAula === a.nombre ? 'selected' : ''}>${esc(a.nombre)}</option>`).join('')}
        </select>
      </div>
      <div class="tabla-cont" id="tabla-conteo">
        <table class="datos">
          <thead><tr><th>Aula</th><th>Artículo</th><th class="num">Cantidad</th></tr></thead>
          <tbody>
            ${conteoFiltrado.map((c) => `<tr><td>${esc(c.aula)}</td><td>${esc(c.articulo)}</td><td class="num"><b>${c.cantidad}</b></td></tr>`).join('') || '<tr><td colspan="3" class="vacio">Sin datos</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <div class="tarjeta">
      <h3>Préstamos vigentes</h3>
      <div class="tabla-cont">
        <table class="datos">
          <thead><tr><th>Bien</th><th>Solicitante</th><th>Pactada</th><th class="num">Días</th><th>Estado</th></tr></thead>
          <tbody>
            ${vigentes.map((p) => `<tr>
              <td>${esc(p.bien)}</td><td>${esc(p.solicitante)}</td>
              <td>${fechaHora(p.fecha_devolucion_pactada)}</td>
              <td class="num">${p.dias_restantes} ${p.vencido ? '<span class="estado est-vencido">vencido</span>' : ''}</td>
              <td>${badgeEstadoPrestamo(p.estado_prestamo)}</td>
            </tr>`).join('') || '<tr><td colspan="5" class="vacio">Sin préstamos vigentes</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
}

function exportarCSV(tipo) {
  let nombre = '', cab = [], datos = [];
  if (tipo === 'resumen') {
    nombre = 'resumen_por_aula.csv';
    cab = ['Aula', 'Tipo', 'Capacidad', 'Bienes', 'Disponibles', 'Prestados', 'Bueno', 'Regular', 'Danado'];
    datos = filas('v_resumen_aula').map((r) => [r.aula, r.tipo_aula, r.capacidad, r.total_bienes, r.disponibles, r.prestados, r.buen_estado, r.estado_regular, r.danados]);
  } else if (tipo === 'conteo') {
    nombre = 'conteo_por_articulo.csv';
    cab = ['Aula', 'Articulo', 'Cantidad'];
    datos = filas('v_conteo_por_aula').map((c) => [c.aula, c.articulo, c.cantidad]);
  } else {
    nombre = 'prestamos_vigentes.csv';
    cab = ['Bien', 'Codigo', 'Solicitante', 'Pactada', 'Dias', 'Vencido', 'Estado'];
    datos = filas('v_prestamos_vigentes').map((p) => [p.bien, p.codigo_barras, p.solicitante, p.fecha_devolucion_pactada, p.dias_restantes, p.vencido ? 'SI' : 'NO', p.estado_prestamo]);
  }
  const csv = '\ufeff' + [cab.join(';')].concat(
    datos.map((f) => f.map((v) => '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"').join(';'))
  ).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  toast('Descargando ' + nombre, 'exito');
}

/* ================= MODALES: AULA Y BIEN ================= */
function modalAula(id) {
  const a = id ? aulaInfo(Number(id)) : null;
  const tipos = filas('tipo_aula');
  mostrarModal(`
    <span class="cerrar-modal" data-accion="cerrar-modal">×</span>
    <h3>${a ? 'Editar aula' : 'Nueva aula'}</h3>
    <form data-form="guardar-aula" data-id="${a ? a.cve_aula : ''}">
      <div class="form-grid">
        <label class="campo"><span>Nombre del aula</span>
          <input id="aula-nombre" required placeholder="Aula de Redes" value="${a ? esc(a.nombre) : ''}">
        </label>
        <label class="campo"><span>Tipo</span>
          <select id="aula-tipo">
            ${tipos.map((t) => `<option value="${t.cve_tipo_aula}" ${a && a.cve_tipo_aula === t.cve_tipo_aula ? 'selected' : ''}>${esc(t.nombre)}</option>`).join('')}
          </select>
        </label>
        <label class="campo"><span>Capacidad</span>
          <input type="number" id="aula-cap" min="1" max="999" value="${a && a.capacidad ? a.capacidad : 30}">
        </label>
        ${a ? `<label class="campo"><span>Código de barras</span><input value="${esc(a.codigo_barras || '')}" disabled></label>` : ''}
      </div>
      <div class="acciones">
        <button class="btn btn-primario" type="submit">${a ? 'Guardar cambios' : 'Crear aula'}</button>
        <button class="btn" type="button" data-accion="cerrar-modal">Cancelar</button>
      </div>
    </form>`);
}

async function guardarAula(e) {
  e.preventDefault();
  const id = e.target.dataset.id;
  const nombre = document.getElementById('aula-nombre').value.trim();
  const tipo = Number(document.getElementById('aula-tipo').value);
  const cap = Number(document.getElementById('aula-cap').value);
  if (!nombre) { toast('Ponle nombre al aula', 'error'); return; }

  try {
    if (id) {
      await escribir({ tabla: 'aula', metodo: 'PATCH', filtro: 'cve_aula=eq.' + id, datos: { nombre: nombre, cve_tipo_aula: tipo, capacidad: cap } });
      toast('Aula actualizada', 'exito');
    } else {
      // siguiente código E3-A-###
      let max = 0;
      for (const a of filas('aula')) {
        const m = /E3-A-(\d+)/.exec(a.codigo_barras || '');
        if (m) max = Math.max(max, Number(m[1]));
      }
      const cod = 'E3-A-' + String(max + 1).padStart(3, '0');
      await escribir({
        tabla: 'aula', metodo: 'POST',
        datos: {
          cve_edificio: (filas('edificio')[0] || {}).cve_edificio || 1,
          cve_tipo_aula: tipo, nombre: nombre, capacidad: cap,
          codigo_barras: cod, codigo_qr: 'QR-' + cod
        },
        resultado: 'cve_aula', clave_res: 'ultima_aula'
      });
      toast('Aula creada con código ' + cod + (navigator.onLine ? '' : ' (pendiente de sincronizar)'), 'exito');
    }
    cerrarModal();
    render();
  } catch (e2) {
    toast('No se pudo guardar: ' + e2.message, 'error');
  }
}

function modalBien(cveAula, cveBien) {
  const aula = aulaInfo(Number(cveAula));
  const articulos = filas('articulos');
  const bien = cveBien ? mapaDe('bienes', 'cve_bien')[cveBien] : null;

  if (bien) {
    const art = mapaDe('articulos', 'cve_articulo')[bien.cve_articulo];
    const aulaDel = aulaInfo(bien.cve_aula);
    const modelo = bien.cve_modelo ? mapaDe('modelos', 'cve_modelo')[bien.cve_modelo] : null;
    mostrarModal(`
      <span class="cerrar-modal" data-accion="cerrar-modal">×</span>
      <h3>${esc(bien.nombre)}</h3>
      ${fotoBienUrl(bien) ? fotoBienHTML(bien, 'foto-bien-grande') : (art && fotoBienUrl(art) ? '<div class="muted">Foto del tipo de articulo</div>' + fotoBienHTML(art, 'foto-bien-grande') : '<div class="foto-bien-vacia">Sin foto registrada. Usa el formulario de abajo para agregarla.</div>')}
      <svg id="barcode-bien"></svg>
      <div class="form-grid" style="margin-top:12px">
        <div class="campo"><span>Código de barras</span><b class="mono">${esc(bien.codigo_barras || '—')}</b></div>
        <div class="campo"><span>Artículo</span><b>${esc(art ? art.nombre : '—')}</b></div>
        ${modelo ? `<div class="campo"><span>Modelo</span><b>${esc(modelo.nombre_modelo || "")}</b>${fotoBienHTML(modelo, "foto-bien-mini")}</div>` : ""}
        <div class="campo"><span>Aula</span><b>${esc(aulaDel ? aulaDel.nombre : '—')}</b></div>
        <div class="campo"><span>Estado físico</span><b>${badgeEstadoFisico(bien.estado_fisico)}</b></div>
        <div class="campo"><span>Préstamo</span><b>${badgeEstadoPrestamo(bien.estado_prestamo)}</b></div>
        <div class="campo"><span>Costo</span><b>${bien.costo_unitario ? '$' + Number(bien.costo_unitario).toFixed(2) : '—'}</b></div>
        <div class="campo"><span>No. serie</span><b class="mono">${esc(bien.no_serie || '—')}</b></div>
        <div class="campo"><span>Fecha de alta</span><b>${fechaCorta(bien.fecha_registro)}</b></div>
        <div class="campo" style="grid-column:1/-1"><span>Descripción</span><b>${esc(bien.descripcion || '—')}</b></div>
      </div>
      ${puedeEscribir() ? `
      <form data-form="editar-bien" data-id="${bien.cve_bien}">
        <h3 style="margin-top:16px">Editar</h3>
        <div class="form-grid">
          <label class="campo"><span>Nombre</span><input id="bien-nombre" value="${esc(bien.nombre)}" required></label>
          <label class="campo"><span>Estado físico</span>
            <select id="bien-estado">
              ${['bueno', 'regular', 'dañado'].map((s) => `<option ${bien.estado_fisico === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </label>
          <label class="campo"><span>Mover al aula</span>
            <select id="bien-aula">
              ${filas('aula').map((a) => `<option value="${a.cve_aula}" ${bien.cve_aula === a.cve_aula ? 'selected' : ''}>${esc(a.nombre)}</option>`).join('')}
            </select>
          </label>
          <label class="campo"><span>Costo</span><input type="number" step="0.01" id="bien-costo" value="${bien.costo_unitario || ''}"></label>
        </div>
        <div class="acciones">
          <button class="btn btn-primario" type="submit">Guardar</button>
          <button class="btn" type="button" data-accion="cerrar-modal">Cerrar</button>
        </div>
      </form>` : '<div class="acciones"><button class="btn" type="button" data-accion="cerrar-modal">Cerrar</button></div>'}`);

    if (S.usuario) {
      const caja = document.getElementById('modal-caja');
      caja.insertAdjacentHTML('beforeend', `
        <form data-form="editar-foto" data-id="${bien.cve_bien}" class="form-foto-bien">
          <h3>Foto del bien</h3>
          <label class="campo"><span>Toma una foto o elige una imagen</span>
            <input id="bien-foto-editar" type="file" accept="image/*" capture="environment" required>
          </label>
          <button class="btn btn-primario" type="submit">Guardar foto</button>
        </form>`);
      if (art) caja.insertAdjacentHTML('beforeend', `
        <form data-form="foto-clasificacion" data-tabla="articulos" data-id="${art.cve_articulo}" class="form-foto-bien">
          <h3>Foto del articulo: ${esc(art.nombre)}</h3>
          ${fotoBienHTML(art, 'foto-bien-mini')}
          <label class="campo"><span>Foto representativa del tipo de bien</span>
            <input id="foto-articulo-${art.cve_articulo}" type="file" accept="image/*" capture="environment" required>
          </label>
          <button class="btn" type="submit">Guardar foto del articulo</button>
        </form>`);
      if (modelo) caja.insertAdjacentHTML('beforeend', `
        <form data-form="foto-clasificacion" data-tabla="modelos" data-id="${modelo.cve_modelo}" class="form-foto-bien">
          <h3>Foto del modelo: ${esc(modelo.nombre_modelo || '')}</h3>
          ${fotoBienHTML(modelo, 'foto-bien-mini')}
          <label class="campo"><span>Foto representativa del modelo (opcional)</span>
            <input id="foto-modelo-${modelo.cve_modelo}" type="file" accept="image/*" capture="environment" required>
          </label>
          <button class="btn" type="submit">Guardar foto del modelo</button>
        </form>`);
    }

    pintarBarcode('barcode-bien', bien.codigo_barras || ('B' + bien.cve_bien), { height: 60, fontSize: 14 });
    return;
  }

  // alta de bien
  mostrarModal(`
    <span class="cerrar-modal" data-accion="cerrar-modal">×</span>
    <h3>Alta de bien · ${esc(aula ? aula.nombre : '')}</h3>
    <form data-form="guardar-bien" data-id="${cveAula}">
      <div class="form-grid">
        <label class="campo" style="grid-column:1/-1"><span>Artículo del clasificador (escribe para buscar)</span>
          <input id="bien-articulo" list="dl-articulos" required placeholder="SILLAS, MONITORES…" autocomplete="off">
          <datalist id="dl-articulos">
            ${articulos.map((a) => `<option value="${esc(a.nombre)}">`).join('')}
          </datalist>
        </label>
        <label class="campo" style="grid-column:1/-1"><span>Nombre del bien</span>
          <input id="bien-nombre-alta" required placeholder="Silla #01">
        </label>
        <label class="campo"><span>Costo</span><input type="number" step="0.01" id="bien-costo-alta" placeholder="850"></label>
        <label class="campo"><span>No. serie (opcional)</span><input id="bien-serie-alta" placeholder="SN-…"></label>
        <label class="campo"><span>Estado físico</span>
          <select id="bien-estado-alta"><option>bueno</option><option>regular</option><option>dañado</option></select>
        </label>
        <label class="campo" style="grid-column:1/-1"><span>Foto del bien (opcional)</span><input id="bien-foto-alta" type="file" accept="image/*" capture="environment"></label>
      </div>
      <div class="acciones">
        <button class="btn btn-primario" type="submit">Dar de alta</button>
        <button class="btn" type="button" data-accion="cerrar-modal">Cancelar</button>
      </div>
    </form>`);
}

async function guardarBien(e) {
  e.preventDefault();
  const cveAula = Number(e.target.dataset.id);
  const nombreArt = document.getElementById('bien-articulo').value.trim();
  const art = filas('articulos').find((a) => a.nombre === nombreArt);
  if (!art) { toast('Elige un artículo válido de la lista', 'error'); return; }
  const nombre = document.getElementById('bien-nombre-alta').value.trim();
  const costo = document.getElementById('bien-costo-alta').value;
  const serie = document.getElementById('bien-serie-alta').value.trim();
  const estado = document.getElementById('bien-estado-alta').value;
  if (!nombre) { toast('Ponle nombre al bien', 'error'); return; }

  try {
    let max = 0;
    for (const b of filas('bienes')) {
      const m = /E3-B-(\d+)/.exec(b.codigo_barras || '');
      if (m) max = Math.max(max, Number(m[1]));
    }
    const cod = 'E3-B-' + String(max + 1).padStart(4, '0');
    const foto = await prepararFotoSeleccionada('bien-foto-alta', cod);
    const datos = Object.assign({
      nombre: nombre, codigo_barras: cod, codigo_qr: 'QR-' + cod,
      no_serie: serie || null, descripcion: 'Alta desde la PWA',
      costo_unitario: costo ? Number(costo) : null,
      cve_articulo: art.cve_articulo, cve_aula: cveAula,
      estado_fisico: estado, estado_prestamo: 'disponible', activo: true
    }, foto);
    if (foto.foto) datos.foto_actualizada_en = new Date().toISOString();
    await escribir({
      tabla: 'bienes', metodo: 'POST',
      datos: datos,
      resultado: 'cve_bien', clave_res: 'ultimo_bien'
    });
    // escribir() ya dejo el registro en la cache local
    cerrarModal();
    toast('Bien dado de alta con código ' + cod + (navigator.onLine ? '' : ' (pendiente de sincronizar)'), 'exito');
    render();
  } catch (e2) {
    toast('No se pudo dar de alta: ' + e2.message, 'error');
  }
}

async function editarBien(e) {
  e.preventDefault();
  const id = e.target.dataset.id;
  const datos = {
    nombre: document.getElementById('bien-nombre').value.trim(),
    estado_fisico: document.getElementById('bien-estado').value,
    cve_aula: Number(document.getElementById('bien-aula').value),
    costo_unitario: document.getElementById('bien-costo').value ? Number(document.getElementById('bien-costo').value) : null
  };
  try {
    await escribir({ tabla: 'bienes', metodo: 'PATCH', filtro: 'cve_bien=eq.' + id, datos: datos });
    // escribir() ya dejo el cambio en la cache local
    cerrarModal();
    toast('Bien actualizado', 'exito');
    render();
  } catch (e2) {
    toast('No se pudo guardar: ' + e2.message, 'error');
  }
}

async function guardarFotoBien(e) {
  e.preventDefault();
  const id = e.target.dataset.id;
  try {
    const foto = await prepararFotoSeleccionada('bien-foto-editar');
    if (!foto.foto) { toast('Selecciona o toma una foto primero', 'error'); return; }
    const datos = Object.assign({}, foto, { foto_actualizada_en: new Date().toISOString() });
    const resultado = await escribir({
      tabla: 'bienes', metodo: 'PATCH', filtro: 'cve_bien=eq.' + id, datos: datos
    });
    cerrarModal();
    render();
    toast(resultado.enCola
      ? 'Foto guardada en el dispositivo; se subira al recuperar internet'
      : 'Foto guardada', 'exito');
  } catch (error) {
    toast('No se pudo guardar la foto: ' + error.message, 'error');
  }
}

async function guardarFotoClasificacion(e) {
  e.preventDefault();
  const tabla = e.target.dataset.tabla;
  const id = e.target.dataset.id;
  const input = e.target.querySelector('input[type="file"]');
  try {
    const foto = await prepararFotoSeleccionada(input.id);
    if (!foto.foto) { toast('Selecciona o toma una foto primero', 'error'); return; }
    const clave = tabla === 'articulos' ? 'cve_articulo' : 'cve_modelo';
    const datos = tabla === 'articulos' ? foto : { foto: foto.foto };
    const resultado = await escribir({
      tabla: tabla, metodo: 'PATCH', filtro: clave + '=eq.' + id, datos: datos
    });
    cerrarModal();
    render();
    toast(resultado.enCola
      ? 'Foto guardada en el dispositivo; se sincronizara al volver internet'
      : 'Foto guardada', 'exito');
  } catch (error) {
    toast('No se pudo guardar la foto: ' + error.message, 'error');
  }
}

/* ================= DELEGACION DE EVENTOS ================= */
function buscarBienesPorTexto(q) {
  const info = aulaInfo(Number(S.arg));
  if (!info) return '';
  const todas = filas('bienes').filter((b) => b.cve_aula === info.cve_aula);
  const l = q.toLowerCase();
  const lista = l ? todas.filter((b) =>
    String(b.nombre).toLowerCase().includes(l) ||
    String(b.codigo_barras || '').toLowerCase().includes(l) ||
    String(b.no_serie || '').toLowerCase().includes(l)) : todas;
  return tablaBienes(lista);
}

async function delegarClick(e) {
  const el = e.target.closest('[data-accion]');
  if (!el) {
    if (e.target.id === 'modal') cerrarModal();
    return;
  }
  const acc = el.dataset.accion;

  switch (acc) {
    case 'ir': ir(el.dataset.vista); break;
    case 'abrir-aula': S.buscarBienes = ''; ir('aula', el.dataset.id); break;
    case 'cerrar-modal': cerrarModal(); break;

    case 'verificar-en-aula':
      S.sesion = { aulaActiva: Number(el.dataset.id), cve_auditoria: null, escaneados: [], ultimo: null };
      try { await crearAuditoria(); } catch (err) { toast(err.message, 'error'); }
      ir('escanear');
      break;

    case 'nueva-aula': modalAula(null); break;
    case 'editar-aula': modalAula(el.dataset.id); break;
    case 'alta-bien': modalBien(el.dataset.id, null); break;
    case 'bien-detalle':
      if (!el.dataset.id) { toast('Este bien todavía no se ha sincronizado con el servidor', 'error'); break; }
      modalBien(null, Number(el.dataset.id));
      break;

    case 'esc-reubicar': escReubicar(Number(el.dataset.id)); break;
    case 'registrar-faltantes': registrarFaltantes(); break;
    case 'terminar-verificacion': terminarVerificacion(); break;

    case 'filtro-prest': S.prestFiltro = el.dataset.op; render(); break;
    case 'nuevo-prestamo': modalNuevoPrestamo(); break;
    case 'prest-accion':
      prestamoAccion(el.dataset.id || null, el.dataset.temp, el.dataset.op);
      break;

    case 'etq-todos':
      bienesFiltradosEtiquetas().slice(0, 300).forEach((b) => S.etq.sel.add(b.cve_bien));
      render(); break;
    case 'etq-ninguno': S.etq.sel.clear(); render(); break;
    case 'etq-imprimir':
      prepararImpresion(S.etq, S.etq.sel.size);
      if (!imprimirEtiquetas('preview-etiquetas')) toast('No hay vista previa que imprimir', 'error');
      break;

    case 'csv': exportarCSV(el.dataset.tipo); break;

    case 'sincronizar':
      if (!navigator.onLine) { toast('Sin conexion: la cola se enviara al volver la red', 'error'); break; }
      toast('Sincronizando operaciones pendientes...');
      await intentarSincronizar(false);
      break;
  }
}

async function delegarSubmit(e) {
  const form = e.target;
  const tipo = form.dataset ? form.dataset.form : null;
  if (tipo === 'nuevo-prestamo') return guardarPrestamo(e);
  if (tipo === 'guardar-aula') return guardarAula(e);
  if (tipo === 'guardar-bien') return guardarBien(e);
  if (tipo === 'editar-bien') return editarBien(e);
  if (tipo === 'editar-foto') return guardarFotoBien(e);
  if (tipo === 'foto-clasificacion') return guardarFotoClasificacion(e);
}

function delegarChange(e) {
  const el = e.target.closest('[data-accion]');
  if (!el) return;
  const acc = el.dataset.accion;

  if (acc === 'etq-toggle') {
    const id = Number(el.dataset.id);
    if (el.checked) S.etq.sel.add(id); else S.etq.sel.delete(id);
    render();
  } else if (acc === 'etq-aula') {
    S.etq.aula = el.value; render();
  } else if (acc === 'etq-preset') {
    S.etq.preset = el.value;
    const p = PRESIONES_ETIQUETA.find((x) => x.id === el.value);
    if (p) { S.etq.ancho = p.ancho; S.etq.alto = p.alto; S.etq.cols = p.cols; S.etq.page = p.page; }
    render();
  } else if (acc === 'etq-campo') {
    S.etq.campos[el.dataset.campo] = el.checked;
    postEtiquetas();
  } else if (acc === 'etq-ancho') { S.etq.ancho = Number(el.value) || 60; postEtiquetas(); }
  else if (acc === 'etq-alto') { S.etq.alto = Number(el.value) || 30; postEtiquetas(); }
  else if (acc === 'etq-cols') { S.etq.cols = Number(el.value) || 3; postEtiquetas(); }
  else if (acc === 'conteo-aula') { S.conteoAula = el.value; render(); }
}

function delegarInput(e) {
  const el = e.target.closest('[data-accion]');
  if (!el) return;
  const acc = el.dataset.accion;

  if (acc === 'buscar-bien') {
    S.buscarBienes = el.value;
    const cont = document.getElementById('lista-bienes');
    if (cont) cont.innerHTML = buscarBienesPorTexto(el.value);
  } else if (acc === 'etq-busq') {
    S.etq.busq = el.value;
    const cont = document.getElementById('etq-lista');
    const lista = bienesFiltradosEtiquetas();
    if (cont) {
      cont.innerHTML = lista.slice(0, 300).map((b) => `
        <label class="check-fila">
          <input type="checkbox" data-accion="etq-toggle" data-id="${b.cve_bien}" ${S.etq.sel.has(b.cve_bien) ? 'checked' : ''}>
          <span><b>${esc(b.nombre)}</b> <span class="muted mono">${esc(b.codigo_barras || '')}</span></span>
        </label>`).join('') || '<div class="vacio">Sin resultados</div>';
    }
  }
}

/* ================= INICIO DE LA APP ================= */
window.addEventListener('load', async () => {
  if ('serviceWorker' in navigator) {
    // La ruta relativa respeta instalaciones bajo subdirectorios (p. ej. GitHub Pages).
    navigator.serviceWorker.register('./service-worker.js', { scope: './' }).catch((e) => {
      console.warn('No se pudo registrar el service worker:', e);
    });
  }

  $('#form-login').addEventListener('submit', hacerLogin);
  $('#btn-salir').addEventListener('click', salir);
  document.addEventListener('click', delegarClick);
  document.addEventListener('submit', delegarSubmit);
  document.addEventListener('change', delegarChange);
  document.addEventListener('input', delegarInput);
  window.addEventListener('hashchange', router);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);

  montarEscaneo(procesarCodigo);   // captura global del lector (una sola vez)

  S.usuario = leerSesion();
  if (!S.usuario) {
    $('#pantalla-login').classList.remove('oculto');
    $('#app-principal').classList.add('oculto');
    return;
  }
  await prepararApp();
  router();
  intentarSincronizar(true);   // reintenta operaciones pendientes al abrir con red
});
