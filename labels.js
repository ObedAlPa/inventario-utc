/* ============================================================
   Etiquetas / stickers con codigo de barra (CODE128)
   ------------------------------------------------------------
   - Dibuja cada etiqueta con JsBarcode (funciona offline).
   - Previsualiza en pantalla en una cuadricula.
   - Imprime con window.print() (Sirve para hoja de etiquetas
     o para impresora chica: se cambia el tamano con @page).
   ============================================================ */

const PRESIONES_ETIQUETA = [
  { id: 'carta24',  nombre: 'Hoja carta · 24 etiquetas (60 × 30 mm)', ancho: 60, alto: 30, cols: 3, page: '' },
  { id: 'carta40',  nombre: 'Hoja carta · 40 etiquetas (48 × 24 mm)',  ancho: 48, alto: 24, cols: 4, page: '' },
  { id: 'etq50',    nombre: 'Etiqueta 50 × 25 mm · impresora chica',   ancho: 50, alto: 25, cols: 1, page: '50mm 25mm' },
  { id: 'etq100',   nombre: 'Etiqueta 100 × 50 mm · impresora chica',  ancho: 100, alto: 50, cols: 1, page: '100mm 50mm' },
  { id: 'personal', nombre: 'Personalizado…',                          ancho: 60, alto: 30, cols: 3, page: '' }
];

/* Opciones de campos que pueden salir en la etiqueta */
const CAMPOS_ETIQUETA = [
  { id: 'nombre',    nombre: 'Nombre del bien',   porDefecto: true },
  { id: 'aula',      nombre: 'Aula y edificio',   porDefecto: true },
  { id: 'articulo',  nombre: 'Artículo del clasificador', porDefecto: false },
  { id: 'serie',     nombre: 'No. de serie',      porDefecto: false },
  { id: 'codigotexto', nombre: 'Código en texto', porDefecto: true }
];

/*
  Dibuja las etiquetas de los bienes dados.
  contenedor: elemento donde se pinta (preview en pantalla)
  cfg: { ancho, alto, cols, campos:{...} }
*/
function pintarEtiquetas(contenedor, bienes, cfg, mapaAulas, mapaArticulos) {
  contenedor.innerHTML = '';
  contenedor.className = 'preview-etiquetas';
  contenedor.style.gridTemplateColumns = 'repeat(' + cfg.cols + ', ' + cfg.ancho + 'mm)';

  bienes.forEach((b) => {
    const aula = mapaAulas[b.cve_aula] || null;
    const art = mapaArticulos[b.cve_articulo] || null;

    const et = document.createElement('div');
    et.className = 'etiqueta';
    et.style.width = cfg.ancho + 'mm';
    et.style.height = cfg.alto + 'mm';

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    et.appendChild(svg);

    if (cfg.campos.nombre && b.nombre) {
      const d = document.createElement('div');
      d.className = 'et-nombre';
      d.textContent = truncar(b.nombre, cfg.ancho > 55 ? 34 : 24);
      et.appendChild(d);
    }
    if (cfg.campos.aula && aula) {
      const d = document.createElement('div');
      d.className = 'et-sub';
      d.textContent = aula.nombre + ' · ' + (aula.edificio_nombre || 'Edificio 3');
      et.appendChild(d);
    }
    if (cfg.campos.articulo && art) {
      const d = document.createElement('div');
      d.className = 'et-sub';
      d.textContent = truncar(art.nombre, cfg.ancho > 55 ? 36 : 26);
      et.appendChild(d);
    }
    if (cfg.campos.serie && b.no_serie) {
      const d = document.createElement('div');
      d.className = 'et-sub';
      d.textContent = 'S/N: ' + b.no_serie;
      et.appendChild(d);
    }
    if (cfg.campos.codigotexto) {
      const d = document.createElement('div');
      d.className = 'et-cod';
      d.textContent = b.codigo_barras || '';
      et.appendChild(d);
    }
    contenedor.appendChild(et);

    try {
      JsBarcode(svg, (b.codigo_barras || ('B' + b.cve_bien)).toString(), {
        format: 'CODE128',
        width: cfg.alto > 40 ? 2 : 1.4,
        height: cfg.alto > 40 ? 34 : 24,
        fontSize: 12,
        margin: 1,
        font: 'Consolas, monospace',
        textMargin: 0,
        displayValue: false
      });
    } catch (e) {
      /* codigo no valido para CODE128: se queda sin barra */
    }
  });
}

function truncar(txt, n) {
  txt = String(txt || '');
  return txt.length > n ? txt.slice(0, n - 1) + '…' : txt;
}

/* Prepara la hoja/tamano de impresion segun la configuracion */
function prepararImpresion(cfg, total) {
  const style = document.getElementById('style-page');
  let page = '';
  if (cfg.page) page = '@page { size: ' + cfg.page + '; margin: 3mm; }';
  else page = '@page { size: letter; margin: 6mm; }';
  style.textContent = page + '\n' +
    '#zona-impresion .preview-etiquetas { grid-template-columns: repeat(' +
    cfg.cols + ', ' + cfg.ancho + 'mm); gap: 3mm; justify-content: center; }';
}

/* Imprime: copia el preview a la zona de impresion y llama a window.print() */
function imprimirEtiquetas(previewId) {
  const origen = document.getElementById(previewId);
  const zona = document.getElementById('zona-impresion');
  if (!origen || !zona) return false;
  zona.innerHTML = origen.innerHTML;
  window.print();
  setTimeout(() => { zona.innerHTML = ''; }, 800);
  return true;
}
