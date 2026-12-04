/* ============================================================
   Cliente REST de Supabase (PostgREST) - sin dependencias
   La app entra con la llave publica (anon). El login se hace
   con la funcion RPC iniciar_sesion de la base de datos.
   ============================================================ */
const SB_URL = 'https://cvgdhygbybgbzmrpfslh.supabase.co';
const SB_KEY = 'sb_publishable_2vEA84fT5ZgiaYpQ0yeSgg_bunfWpXP';

function sbCabeceras(extra) {
  return Object.assign({
    'apikey': SB_KEY,
    'Content-Type': 'application/json'
  }, extra || {});
}

/* Ejecuta una peticion REST. Lanza Error con el mensaje del servidor. */
async function sbFetch(ruta, metodo, cuerpo, extra) {
  const opciones = { method: metodo || 'GET', headers: sbCabeceras(extra) };
  if (cuerpo !== undefined && cuerpo !== null) opciones.body = JSON.stringify(cuerpo);

  let res;
  try {
    res = await fetch(SB_URL + '/rest/v1/' + ruta, opciones);
  } catch (e) {
    const err = new Error('SIN_RED');
    err.red = true;
    throw err;
  }
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.text()).slice(0, 300); } catch (e) {}
    const err = new Error('HTTP ' + res.status + ' ' + msg);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return null;
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

/* PostgREST responde con un ARREGLO [{fila}] al crear/actualizar con
   return=representation; aqui se normaliza a la fila simple. */
function _filaUnica(res) {
  if (Array.isArray(res)) return res.length ? res[0] : null;
  return res;
}

function sbSelect(ruta) { return sbFetch(ruta, 'GET'); }

function sbInsert(tabla, fila) {
  return sbFetch(tabla, 'POST', fila, { 'Prefer': 'return=representation' })
    .then(_filaUnica);
}

function sbUpdate(tabla, filtro, parche) {
  return sbFetch(tabla + '?' + filtro, 'PATCH', parche, { 'Prefer': 'return=representation' })
    .then(_filaUnica);
}

function sbDelete(tabla, filtro) {
  return sbFetch(tabla + '?' + filtro, 'DELETE');
}

/* Sube una foto comprimida al bucket publico de Storage. */
async function sbSubirFoto(blob, ruta) {
  const rutaSegura = String(ruta).split('/').map(encodeURIComponent).join('/');
  let res;
  try {
    res = await fetch(SB_URL + '/storage/v1/object/bienes-fotos/' + rutaSegura, {
      method: 'POST',
      headers: {
        'apikey': SB_KEY,
        'Content-Type': blob.type || 'image/jpeg',
        'x-upsert': 'true'
      },
      body: blob
    });
  } catch (e) {
    const err = new Error('SIN_RED al subir foto');
    err.red = true;
    throw err;
  }
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.text()).slice(0, 300); } catch (_) {}
    const err = new Error('Storage HTTP ' + res.status + ' ' + msg);
    err.status = res.status;
    throw err;
  }
  return SB_URL + '/storage/v1/object/public/bienes-fotos/' + rutaSegura;
}

/* Lectura paginada (para tablas grandes como articulos, ~1592 filas).
   Nota: en Supabase NO se debe enviar "limit" junto con "Range"
   (devuelve HTTP 416); el header Range solo ya trae su limite. */
async function sbPaginado(tabla, select, porPagina) {
  const tam = porPagina || 1000;
  let salida = [], desde = 0;
  for (;;) {
    let filas;
    try {
      filas = await sbFetch(
        tabla + '?select=' + select,
        'GET', null, { 'Range': desde + '-' + (desde + tam - 1) }
      );
    } catch (e) {
      if (e.status === 416) break;   // rango mas alla del final: termino
      throw e;
    }
    salida = salida.concat(filas || []);
    if (!filas || filas.length < tam) break;
    desde += tam;
    if (desde > 50000) break;
  }
  return salida;
}

/* Llamada a una funcion RPC de la base de datos (login, etc.) */
function sbRpc(nombre, argumentos) {
  return sbFetch('rpc/' + nombre, 'POST', argumentos || {});
}
