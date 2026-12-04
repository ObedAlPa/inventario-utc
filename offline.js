/* ============================================================
   Capa OFFLINE - IndexedDB
   ------------------------------------------------------------
   1) datos  : cache de las tablas para que la app lea y escriba
               aunque no haya internet.
   2) cola    : operaciones hechas sin conexion que se envian
               solas cuando vuelve la red (sincronizacion).
   3) mapa_ids: recuerda los ids reales de filas creadas offline
               (para poder adjuntar los registros hijas, p. ej.
               los detalles de una auditoria creada sin red).
   ============================================================ */
const IDB_NOMBRE = 'inventario_utc';
const IDB_VERSION = 1;

/* Tablas que se cachean completas */
const TABLAS_CACHE = [
  'edificio', 'tipo_aula', 'aula', 'tipos_bien', 'familias_articulos',
  'articulos', 'marcas', 'modelos', 'persona', 'usuarios', 'roles',
  'motivo_de_movimiento', 'bienes', 'prestamos', 'auditorias',
  'auditoria_detalle', 'bitacora_movimientos'
];
const VISTAS_CACHE = ['v_resumen_aula', 'v_conteo_por_aula', 'v_prestamos_vigentes'];
const TODAS = TABLAS_CACHE.concat(VISTAS_CACHE);

let _idb = null;

/* Solicita al navegador conservar los datos de la app en móviles. */
async function solicitarAlmacenamientoPersistente() {
  if (!navigator.storage || !navigator.storage.persist) return false;
  try {
    if (navigator.storage.persisted && await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch (_) { return false; }
}

function idbAbrir() {
  if (_idb) return Promise.resolve(_idb);
  return new Promise((resolver, rechazar) => {
    const req = indexedDB.open(IDB_NOMBRE, IDB_VERSION);
    req.onupgradeneeded = (e) => {
      const bd = e.target.result;
      if (!bd.objectStoreNames.contains('datos')) bd.createObjectStore('datos', { keyPath: 'tabla' });
      if (!bd.objectStoreNames.contains('cola')) bd.createObjectStore('cola', { keyPath: 'id_local', autoIncrement: true });
      if (!bd.objectStoreNames.contains('meta')) bd.createObjectStore('meta', { keyPath: 'clave' });
    };
    req.onsuccess = (e) => { _idb = e.target.result; resolver(_idb); };
    req.onerror = (e) => rechazar(e.target.error);
  });
}

async function idbPoner(store, valor) {
  const bd = await idbAbrir();
  return new Promise((resolver, rechazar) => {
    const tx = bd.transaction(store, 'readwrite');
    tx.objectStore(store).put(valor);
    tx.oncomplete = () => resolver();
    tx.onerror = (e) => rechazar(e.target.error);
  });
}

async function idbTraer(store, clave) {
  const bd = await idbAbrir();
  return new Promise((resolver, rechazar) => {
    const req = bd.transaction(store, 'readonly').objectStore(store).get(clave);
    req.onsuccess = () => resolver(req.result);
    req.onerror = (e) => rechazar(e.target.error);
  });
}

async function idbTraerTodo(store) {
  const bd = await idbAbrir();
  return new Promise((resolver, rechazar) => {
    const req = bd.transaction(store, 'readonly').objectStore(store).getAll();
    req.onsuccess = () => resolver(req.result || []);
    req.onerror = (e) => rechazar(e.target.error);
  });
}

async function idbBorrar(store, clave) {
  const bd = await idbAbrir();
  return new Promise((resolver, rechazar) => {
    const tx = bd.transaction(store, 'readwrite');
    tx.objectStore(store).delete(clave);
    tx.oncomplete = () => resolver();
    tx.onerror = (e) => rechazar(e.target.error);
  });
}

/* ---------------- cache de tablas ---------------- */
async function guardarTabla(tabla, filas) {
  await idbPoner('datos', { tabla: tabla, filas: filas, actualizado: new Date().toISOString() });
}

async function leerTabla(tabla) {
  const reg = await idbTraer('datos', tabla);
  return reg ? reg.filas : null;
}

/* Descarga TODAS las tablas desde Supabase y las guarda en cache */
async function refrescarServidor(tablas) {
  const lista = tablas || TODAS;
  const errores = [];
  await Promise.all(lista.map(async (t) => {
    try {
      const filas = (t === 'articulos')
        ? await sbPaginado('articulos', 'cve_articulo,clave,nombre,cve_familia,foto,foto_mime')
        : await sbSelect(t + '?select=*&limit=5000');
      await guardarTabla(t, filas || []);
    } catch (e) {
      errores.push(t + ': ' + e.message);
    }
  }));
  if (errores.length) throw new Error('No se pudieron actualizar: ' + errores.join(' | '));
}

/* ---------------- cola de sincronizacion ---------------- */
async function encolar(op) {
  /* op: { tabla, metodo:'POST'|'PATCH'|'DELETE', filtro?, datos?,
           dep?:{campo, clave}, resultado?, clave_res? } */
  await idbPoner('cola', Object.assign({ fecha: new Date().toISOString() }, op));
}

async function colaPendiente() {
  const ops = await idbTraerTodo('cola');
  return ops;
}

async function metaLeer(clave) {
  const reg = await idbTraer('meta', clave);
  return reg ? reg.valor : null;
}

async function metaGuardar(clave, valor) {
  await idbPoner('meta', { clave: clave, valor: valor });
}

function esConflictoCodigoBarras(error, tabla) {
  return (tabla === 'aula' || tabla === 'bienes') && error && error.status === 409 &&
    String(error.message).includes('23505') && String(error.message).toLowerCase().includes('codigo_barras');
}

async function siguienteCodigoBarras(tabla, operaciones) {
  const prefijo = tabla === 'aula' ? 'E3-A-' : 'E3-B-';
  const ancho = tabla === 'aula' ? 3 : 4;
  const filasServidor = await sbPaginado(tabla, 'codigo_barras');
  const codigosServidor = (filasServidor || []).map((f) => f.codigo_barras).filter(Boolean);
  const codigosPendientes = (operaciones || [])
    .filter((op) => op.tabla === tabla && op.datos && op.datos.codigo_barras)
    .map((op) => op.datos.codigo_barras);
  const usados = new Set(codigosServidor.concat(codigosPendientes));
  let max = 0;
  for (const codigo of codigosServidor) {
    const m = new RegExp('^' + prefijo + '(\\d+)$').exec(String(codigo));
    if (m) max = Math.max(max, Number(m[1]));
  }
  let nuevo;
  do { max++; nuevo = prefijo + String(max).padStart(ancho, '0'); }
  while (usados.has(nuevo));
  return nuevo;
}

async function actualizarCodigoPendiente(tabla, anterior, nuevo) {
  const reg = await idbTraer('datos', tabla);
  if (!reg) return;
  const filas = reg.filas.map((fila) => {
    if (fila && fila._pendiente && fila.codigo_barras === anterior) {
      const codigo_qr = String(fila.codigo_qr || '').startsWith('QR-')
        ? 'QR-' + nuevo : fila.codigo_qr;
      return Object.assign({}, fila, { codigo_barras: nuevo, codigo_qr: codigo_qr });
    }
    return fila;
  });
  await guardarTabla(tabla, filas);
  if (typeof S !== 'undefined' && S && S.datos) S.datos[tabla] = filas;
}

function fotoBlobDataURLOffline(blob) {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(lector.result);
    lector.onerror = () => rechazar(new Error('No se pudo migrar la foto pendiente'));
    lector.readAsDataURL(blob);
  });
}

/*
  Escribe en Supabase. Si no hay red (o la red se cae), la
  operacion se encola y se aplica localmente para que el usuario
  siga viendo su dato. Al volver la red se envia solo.
*/
async function escribir(op) {
  const enRed = navigator.onLine;
  if (enRed) {
    try {
      let fila = null;
      if (op.metodo === 'POST') fila = await sbInsert(op.tabla, op.datos);
      else if (op.metodo === 'PATCH') fila = await sbUpdate(op.tabla, op.filtro, op.datos);
      else if (op.metodo === 'DELETE') await sbDelete(op.tabla, op.filtro);
      await aplicarLocal(op, fila);
      return { enCola: false, fila: fila };
    } catch (e) {
      if (!e.red) throw e;          // error del servidor: no se encola
      // se cayo la red a mitad: cae a modo offline
    }
  }
  if (op.metodo === 'POST' && !op.clave_local) {
    op.clave_local = 'TMP-' + Date.now() + '-' + Math.floor(Math.random() * 1000000);
  }
  await encolar(op);
  await aplicarLocal(op, null);
  await actualizarChipPendientes();
  // navigator.onLine puede ser true aunque Supabase aún no responda.
  // Reintenta la cola poco después de guardar la operación local.
  if (navigator.onLine && typeof intentarSincronizar === 'function') {
    setTimeout(() => intentarSincronizar(true), 1000);
  }
  return { enCola: true, fila: null };
}

/* Aplica la operacion en la cache local (optimista) */
async function aplicarLocal(op, filaServidor) {
  const reg = await idbTraer('datos', op.tabla);
  if (!reg) return;
  const filas = reg.filas.slice();

  if (op.metodo === 'POST') {
    if (filaServidor) {
      for (let i = filas.length - 1; i >= 0; i--) {
        const esTemporal = filas[i] && filas[i]._pendiente &&
          ((op.clave_local && filas[i]._clave_temp === op.clave_local) ||
           (!op.clave_local && filas[i].codigo_barras === op.datos.codigo_barras));
        if (esTemporal) filas.splice(i, 1);
      }
    }
    const nueva = filaServidor || Object.assign({}, op.datos, {
      _pendiente: true,
      _clave_temp: op.clave_local || ('TMP-' + Date.now() + '-' + Math.floor(Math.random() * 1000))
    });
    if (!filaServidor && op.fotoPreview) nueva._foto_local = op.fotoPreview;
    if (!filaServidor && op.datos && op.datos.cve_bien === undefined && op.tabla === 'auditoria_detalle') {
      /* se resuelve al sincronizar */
    }
    filas.push(nueva);
  } else if (op.metodo === 'PATCH') {
    const campo = (op.filtro || '').split('=')[0];
    const valor = decodeURIComponent(((op.filtro || '').split('eq.')[1] || ''));
    for (let i = 0; i < filas.length; i++) {
      if (String(filas[i][campo]) === String(valor)) {
        filas[i] = Object.assign({}, filas[i], op.datos, filaServidor ? {} : { _pendiente: true });
        if (!filaServidor && op.fotoPreview) filas[i]._foto_local = op.fotoPreview;
        if (filaServidor) filas[i] = Object.assign(filas[i], filaServidor);
      }
    }
  } else if (op.metodo === 'DELETE') {
    const campo = (op.filtro || '').split('=')[0];
    const valor = decodeURIComponent(((op.filtro || '').split('eq.')[1] || ''));
    for (let i = filas.length - 1; i >= 0; i--) {
      if (String(filas[i][campo]) === String(valor)) filas.splice(i, 1);
    }
  }
  await guardarTabla(op.tabla, filas);
  // mantiene tambien la memoria de la app al dia (evita filas duplicadas)
  if (typeof S !== 'undefined' && S && S.datos) S.datos[op.tabla] = filas;
}

/*
  Envia la cola en orden. Si una operacion dependia de otra
  (dep), usa el id real que devolvio el servidor.
*/
async function sincronizar() {
  if (!navigator.onLine) return { enviadas: 0 };
  const ops = await colaPendiente();
  if (!ops.length) return { enviadas: 0 };

  const mapa = (await metaLeer('mapa_ids')) || {};
  const tablasTocadas = {};
  const codigosAjustados = [];
  let enviadas = 0;

  for (const op of ops) {
    const datos = Object.assign({}, op.datos);
    // Migra operaciones de la version anterior que guardaban la foto como Blob.
    if (!datos.foto && op.fotoPreview) {
      datos.foto = op.fotoPreview;
      datos.foto_mime = 'image/jpeg';
      if (op.tabla === 'bienes') datos.foto_actualizada_en = new Date().toISOString();
      op.datos = Object.assign({}, op.datos, datos);
      delete op.fotoBlob;
      delete op.fotoPreview;
      delete op.fotoRuta;
      await idbPoner('cola', op);
    } else if (!datos.foto && op.fotoBlob) {
      datos.foto = await fotoBlobDataURLOffline(op.fotoBlob);
      datos.foto_mime = 'image/jpeg';
      if (op.tabla === 'bienes') datos.foto_actualizada_en = new Date().toISOString();
      op.datos = Object.assign({}, op.datos, datos);
      delete op.fotoBlob;
      delete op.fotoRuta;
      await idbPoner('cola', op);
    }
    if (op.dep) {
      const id = mapa[op.dep.clave];
      if (id === undefined || id === null) continue; // no listo aun
      datos[op.dep.campo] = id;
    }
    let fila = null;
    try {
      if (op.metodo === 'POST' && (op.tabla === 'aula' || op.tabla === 'bienes')) {
        let reintentosCodigo = 0;
        for (;;) {
          try {
            fila = await sbInsert(op.tabla, datos);
            break;
          } catch (error) {
            if (!esConflictoCodigoBarras(error, op.tabla) || reintentosCodigo >= 5) throw error;
            const anterior = datos.codigo_barras;
            const nuevo = await siguienteCodigoBarras(op.tabla, ops);
            datos.codigo_barras = nuevo;
            if (String(datos.codigo_qr || '').startsWith('QR-')) datos.codigo_qr = 'QR-' + nuevo;
            op.datos = Object.assign({}, op.datos, {
              codigo_barras: nuevo,
              codigo_qr: datos.codigo_qr
            });
            // Persiste el código corregido antes de reintentar el envío.
            await idbPoner('cola', op);
            await actualizarCodigoPendiente(op.tabla, anterior, nuevo);
            codigosAjustados.push({ tabla: op.tabla, codigo: nuevo });
            reintentosCodigo++;
          }
        }
      }
      else if (op.metodo === 'POST') fila = await sbInsert(op.tabla, datos);
      else if (op.metodo === 'PATCH') fila = await sbUpdate(op.tabla, op.filtro, datos);
      else if (op.metodo === 'DELETE') await sbDelete(op.tabla, op.filtro);
    } catch (error) {
      error.message = 'Tabla ' + op.tabla + ' (' + op.metodo + '): ' + error.message;
      throw error;
    }

    if (op.resultado && fila) {
      mapa[op.clave_res] = fila[op.resultado];
      await metaGuardar('mapa_ids', mapa);
    }
    await aplicarLocal(op, fila);
    await idbBorrar('cola', op.id_local);
    tablasTocadas[op.tabla] = true;
    enviadas++;
  }

  // refresca desde el servidor lo que cambio (quita filas temporales)
  const tablas = Object.keys(tablasTocadas);
  let errorRefresco = null;
  if (tablas.length) {
    try {
      await refrescarServidor(tablas);
      for (const t of tablas) delete tablasTocadas[t];
    } catch (error) {
      // Las escrituras ya fueron aceptadas por Supabase y retiradas de la cola.
      // No reportarlas como fallidas por un error al refrescar la lectura.
      errorRefresco = error.message;
    }
  }
  await actualizarChipPendientes();
  return { enviadas: enviadas, errorRefresco: errorRefresco, codigosAjustados: codigosAjustados };
}

async function actualizarChipPendientes() {
  const chip = document.getElementById('chip-pendientes');
  const btn = document.getElementById('btn-sync');
  if (!chip) return;
  const ops = await colaPendiente();
  if (ops.length) {
    chip.classList.remove('oculto');
    chip.textContent = ops.length + ' pendiente' + (ops.length > 1 ? 's' : '');
    if (btn) btn.classList.remove('oculto');
  } else {
    chip.classList.add('oculto');
    if (btn) btn.classList.add('oculto');
  }
}

/* ---------------- sesion ---------------- */
function guardarSesion(usuario) {
  localStorage.setItem('inv_sesion', JSON.stringify(usuario));
}

function leerSesion() {
  try { return JSON.parse(localStorage.getItem('inv_sesion') || 'null'); }
  catch (e) { return null; }
}

function cerrarSesion() {
  localStorage.removeItem('inv_sesion');
}
