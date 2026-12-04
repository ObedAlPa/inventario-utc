/* ============================================================
   Lector de codigos de barra (dispositivo tipo teclado / HID)
   ------------------------------------------------------------
   Casi todos los lectores USB/Bluetooth "imprimen" el codigo
   como si fueran un teclado y terminan con Enter. Aqui se
   capturan de dos formas:
   1) El campo de escaneo visible (se vincula en cada pintado
      de la vista, porque el campo se recrea al renderizar).
   2) Captura global: si llegan varias teclas muy seguidas
      (<120 ms entre teclas) y terminan en Enter mientras el
      usuario NO esta escribiendo en otro campo, se toma como
      escaneo. Asi funciona aunque el foco este en cualquier lado.
   ============================================================ */

let _cbEscaneo = null;          // funcion que recibe el codigo
let _globalMontado = false;
let _campoActual = null;        // elemento input vinculado
let _buf = '';
let _ultimaTecla = 0;

function montarEscaneo(callback) {
  _cbEscaneo = callback;
  if (_globalMontado) return;   // el listener global se agrega UNA sola vez
  _globalMontado = true;

  document.addEventListener('keydown', (e) => {
    const activo = document.activeElement || {};
    const enCampo = ['INPUT', 'TEXTAREA', 'SELECT'].includes(activo.tagName);
    const esCampoEscaneo = activo && activo.id === 'campo-escaneo';
    const ahora = Date.now();

    if (e.key === 'Enter') {
      if (esCampoEscaneo) return;              // lo maneja el propio campo
      if (enCampo) { _buf = ''; return; }      // escribiendo a mano en otro campo
      if (_buf.length >= 3 && ahora - _ultimaTecla < 400) {
        const codigo = _buf;
        _buf = '';
        if (_cbEscaneo) _cbEscaneo(codigo);
      } else {
        _buf = '';
      }
      return;
    }

    if (enCampo) { _buf = ''; return; }        // no acumula si hay un campo enfocado
    if (e.key.length !== 1) { _buf = ''; return; }

    if (ahora - _ultimaTecla > 120) _buf = ''; // pausa = tecleo manual
    _buf += e.key;
    _ultimaTecla = ahora;
  });
}

/*
  Vincula el campo visible de escaneo. Se llama despues de cada
  pintado de la vista (el input es nuevo cada vez).
*/
function enfocarEscaneo() {
  const campo = document.getElementById('campo-escaneo');
  if (!campo) return;
  if (_campoActual !== campo) {
    _campoActual = campo;
    campo.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const v = campo.value.trim();
      campo.value = '';
      if (v && _cbEscaneo) _cbEscaneo(v);
    });
  }
  campo.focus();
  campo.value = '';
}
