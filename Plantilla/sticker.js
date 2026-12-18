/* ===== Crear sticker: recorte, borde y texto =====
   - "persona": recorta automáticamente a la persona (MediaPipe, solo se descarga al usarlo).
   - "circulo": recorte redondo.
   - "tal-cual": la imagen como está (ideal para stickers de WhatsApp, que ya vienen recortados).
   Todo se procesa en el celu; la imagen no se sube a ningún lado. */
(function () {
  'use strict';

  const VERSION_MP = '1.2.3';
  const CDN_MP = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION_MP}`;
  const MODELO = new URL('modelos/selfie_segmenter.tflite', document.currentScript.src).href;

  const LADO_TRABAJO = 512; // tamaño al que se achica la foto para procesarla
  const LADO_FINAL = 320; // tamaño máximo del sticker que va a la cancha

  // ===== Utilidades de canvas =====
  function lienzo(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }

  function cargarImagen(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('imagen'));
      };
      img.src = url;
    });
  }

  function tieneTransparencia(c) {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let transparentes = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) transparentes++;
    return transparentes / (c.width * c.height) > 0.02;
  }

  /** Lee la imagen elegida y la deja lista para editar. */
  async function preparar(blob) {
    if (!blob || !/^image\//.test(blob.type || 'image/')) throw new Error('imagen');
    const img = await cargarImagen(blob);
    const escala = Math.min(1, LADO_TRABAJO / Math.max(img.naturalWidth, img.naturalHeight));
    const base = lienzo(img.naturalWidth * escala, img.naturalHeight * escala);
    base.getContext('2d').drawImage(img, 0, 0, base.width, base.height);
    return { base, transparente: tieneTransparencia(base), mascara: null };
  }

  // ===== Recorte automático (MediaPipe) =====
  let segmentador = null;

  async function cargarSegmentador() {
    if (segmentador) return segmentador;
    segmentador = (async () => {
      const vision = await import(`${CDN_MP}/vision_bundle.mjs`);
      const archivos = await vision.FilesetResolver.forVisionTasks(`${CDN_MP}/wasm`);
      return vision.ImageSegmenter.createFromOptions(archivos, {
        baseOptions: { modelAssetPath: MODELO, delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    })();
    segmentador.catch(() => (segmentador = null)); // se puede reintentar (p. ej. sin señal)
    return segmentador;
  }

  /** Máscara (0–255 por píxel) de la persona, del tamaño de `base`. */
  async function mascaraPersona(base) {
    const seg = await cargarSegmentador();
    const resultado = seg.segment(base);
    try {
      const masks = resultado.confidenceMasks || [];
      // selfie_segmenter devuelve un canal con la probabilidad de "persona".
      const conf = masks[masks.length - 1].getAsFloat32Array();
      return limpiarMascara(conf, base.width, base.height);
    } finally {
      resultado.close();
    }
  }

  // Borde suave + quedarse con las siluetas grandes (saca manchas sueltas del fondo).
  function limpiarMascara(conf, w, h) {
    const n = w * h;
    const dentro = new Uint8Array(n);
    for (let i = 0; i < n; i++) dentro[i] = conf[i] > 0.5 ? 1 : 0;

    const etiqueta = new Int32Array(n);
    const tamanos = [0];
    const pila = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      if (!dentro[i] || etiqueta[i]) continue;
      const id = tamanos.length;
      let tope = 0;
      let tam = 0;
      pila[tope++] = i;
      etiqueta[i] = id;
      while (tope) {
        const p = pila[--tope];
        tam++;
        const x = p % w;
        const vecinos = [p - w, p + w, x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1];
        for (const v of vecinos) {
          if (v >= 0 && v < n && dentro[v] && !etiqueta[v]) {
            etiqueta[v] = id;
            pila[tope++] = v;
          }
        }
      }
      tamanos.push(tam);
    }
    const mayor = Math.max(0, ...tamanos);
    const sirve = tamanos.map((t) => t >= mayor * 0.15 && t > 0);

    const alfa = new Uint8ClampedArray(n);
    for (let i = 0; i < n; i++) {
      // suavizado del borde: 0.35 → transparente, 0.65 → opaco
      const t = Math.min(1, Math.max(0, (conf[i] - 0.35) / 0.3));
      const suave = t * t * (3 - 2 * t);
      const id = etiqueta[i];
      // los píxeles del borde suave (fuera del umbral) se quedan si están pegados a una silueta válida
      alfa[i] = id ? (sirve[id] ? 255 : 0) : Math.round(suave * 255);
    }
    if (mayor === 0) return alfa; // no encontró a nadie: la máscara queda vacía
    // los semitransparentes que no tocan ninguna silueta válida se descartan
    for (let i = 0; i < n; i++) {
      if (etiqueta[i] || !alfa[i]) continue;
      const x = i % w;
      const cerca = [i - w, i + w, x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - 2 * w, i + 2 * w];
      if (!cerca.some((v) => v >= 0 && v < n && etiqueta[v] && sirve[etiqueta[v]])) alfa[i] = 0;
    }
    return alfa;
  }

  // ===== Composición =====
  function aplicarMascara(base, alfa) {
    const c = lienzo(base.width, base.height);
    const ctx = c.getContext('2d');
    ctx.drawImage(base, 0, 0);
    const datos = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < alfa.length; i++) datos.data[i * 4 + 3] = Math.min(datos.data[i * 4 + 3], alfa[i]);
    ctx.putImageData(datos, 0, 0);
    return c;
  }

  function recortarVacio(c, margen) {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        if (d[(y * c.width + x) * 4 + 3] > 12) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null; // todo transparente
    const w = x1 - x0 + 1 + margen * 2;
    const h = y1 - y0 + 1 + margen * 2;
    const r = lienzo(w, h);
    r.getContext('2d').drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, margen, margen, x1 - x0 + 1, y1 - y0 + 1);
    return r;
  }

  function circulo(base) {
    const lado = Math.min(base.width, base.height);
    const c = lienzo(lado, lado);
    const ctx = c.getContext('2d');
    ctx.beginPath();
    ctx.arc(lado / 2, lado / 2, lado / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(base, (base.width - lado) / 2, (base.height - lado) / 2, lado, lado, 0, 0, lado, lado);
    return c;
  }

  // Borde blanco tipo sticker: la silueta en blanco, corrida en círculo, debajo de la imagen.
  function conBorde(c, grosor) {
    const silueta = lienzo(c.width, c.height);
    const sctx = silueta.getContext('2d');
    sctx.drawImage(c, 0, 0);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillStyle = '#fff';
    sctx.fillRect(0, 0, silueta.width, silueta.height);

    const r = lienzo(c.width + grosor * 2, c.height + grosor * 2);
    const ctx = r.getContext('2d');
    const pasos = 24;
    for (let i = 0; i < pasos; i++) {
      const a = (i / pasos) * Math.PI * 2;
      ctx.drawImage(silueta, grosor + Math.cos(a) * grosor, grosor + Math.sin(a) * grosor);
    }
    ctx.drawImage(silueta, grosor, grosor); // tapa huecos chicos del medio
    ctx.drawImage(c, grosor, grosor);
    return r;
  }

  async function conTexto(c, texto) {
    const t = texto.trim().toUpperCase();
    if (!t) return c;
    const familia = '"Barlow Condensed", "Arial Narrow", Impact, sans-serif';
    try {
      await document.fonts.load(`800 40px ${familia}`);
    } catch (e) {
      /* sin la letra: usa la alternativa */
    }
    const ancho = Math.max(c.width, 220);
    let tam = Math.round(ancho * 0.2);
    const medir = (s) => {
      const ctx = lienzo(1, 1).getContext('2d');
      ctx.font = `800 ${s}px ${familia}`;
      return ctx.measureText(t).width;
    };
    while (tam > 14 && medir(tam) > ancho * 0.94) tam--;
    const contorno = Math.max(3, Math.round(tam * 0.16));
    const altoTexto = Math.round(tam * 1.05);
    // el texto se apoya sobre la parte de abajo del sticker
    const solape = Math.round(altoTexto * 0.45);
    const r = lienzo(ancho, c.height + altoTexto - solape + contorno);
    const ctx = r.getContext('2d');
    ctx.drawImage(c, (ancho - c.width) / 2, 0);
    ctx.font = `800 ${tam}px ${familia}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = contorno;
    ctx.strokeStyle = '#111';
    const y = r.height - contorno - Math.round(tam * 0.08);
    ctx.strokeText(t, ancho / 2, y);
    ctx.fillStyle = '#fff';
    ctx.fillText(t, ancho / 2, y);
    return r;
  }

  function achicar(c, lado) {
    const escala = Math.min(1, lado / Math.max(c.width, c.height));
    if (escala === 1) return c;
    const r = lienzo(c.width * escala, c.height * escala);
    const ctx = r.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c, 0, 0, r.width, r.height);
    return r;
  }

  /**
   * Arma el sticker. opciones: { forma: 'persona'|'circulo'|'tal-cual', borde: bool, texto: string }
   * Devuelve un canvas listo para mostrar o exportar.
   */
  async function componer(prep, opciones) {
    const grosor = Math.max(4, Math.round(Math.max(prep.base.width, prep.base.height) * 0.022));
    let c;
    if (opciones.forma === 'persona') {
      if (!prep.mascara) prep.mascara = await mascaraPersona(prep.base);
      c = recortarVacio(aplicarMascara(prep.base, prep.mascara), 0);
      if (!c) throw new Error('sin-persona');
    } else if (opciones.forma === 'circulo') {
      c = circulo(prep.base);
    } else {
      c = prep.transparente ? recortarVacio(prep.base, 0) || prep.base : prep.base;
    }
    if (opciones.borde) {
      c = opciones.forma === 'tal-cual' && !prep.transparente ? marcoBlanco(c, grosor) : conBorde(c, grosor);
    }
    c = await conTexto(c, opciones.texto || '');
    return achicar(c, LADO_FINAL);
  }

  // Foto rectangular sin recortar: borde blanco con esquinas redondeadas.
  function marcoBlanco(c, grosor) {
    const r = lienzo(c.width + grosor * 2, c.height + grosor * 2);
    const ctx = r.getContext('2d');
    const radio = grosor * 2.5;
    const caja = (x, y, w, h, rr) => {
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    };
    ctx.fillStyle = '#fff';
    caja(0, 0, r.width, r.height, radio);
    ctx.fill();
    ctx.save();
    caja(grosor, grosor, c.width, c.height, radio * 0.6);
    ctx.clip();
    ctx.drawImage(c, grosor, grosor);
    ctx.restore();
    return r;
  }

  /** WebP si el navegador lo sabe codificar; si no, PNG. */
  function aDataURL(c) {
    const webp = c.toDataURL('image/webp', 0.85);
    if (webp.startsWith('data:image/webp')) return webp;
    return c.toDataURL('image/png');
  }

  window.TatanSticker = { preparar, componer, aDataURL, precargar: cargarSegmentador };
})();
