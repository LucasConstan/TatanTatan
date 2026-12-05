/* ===== Mudanza a la dirección nueva =====
   TatanTatan se mudó de lucasconstan.github.io/TatanTatan a NUEVA.
   - En la dirección vieja: lleva a la misma página en la nueva, con lo guardado en
     este celu (grupos, quién sos, plantilla) dentro del link, para que nadie pierda nada.
   - En la nueva: si llega esa información y este celu todavía no tiene nada guardado,
     la copia. Nunca pisa datos existentes.
   Se carga en el <head>, antes que todo, para redirigir sin mostrar la página vieja. */
(function () {
  'use strict';

  const NUEVA = 'https://tatantatan.pages.dev';
  const HOST_VIEJO = 'lucasconstan.github.io';
  const PREFIJO_VIEJO = '/TatanTatan';
  const CLAVES = ['tatan.v1.divisor', 'tatan.v1.plantilla', 'tatan.v1.equipos'];
  const MARCA = 'tatan.v1.migrado';
  const MAXIMO = 100000; // caracteres del link

  function aBase64Url(texto) {
    const bytes = new TextEncoder().encode(texto);
    let s = '';
    bytes.forEach((b) => (s += String.fromCharCode(b)));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function deBase64Url(texto) {
    const b64 = texto.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  }

  function leerHash() {
    const params = {};
    location.hash
      .replace(/^#/, '')
      .split('&')
      .forEach((parte) => {
        const i = parte.indexOf('=');
        if (i > 0) params[parte.slice(0, i)] = parte.slice(i + 1);
      });
    return params;
  }

  // ===== En la dirección vieja: redirigir con los datos =====
  if (location.hostname === HOST_VIEJO) {
    let ruta = location.pathname;
    if (ruta.startsWith(PREFIJO_VIEJO)) ruta = ruta.slice(PREFIJO_VIEJO.length) || '/';

    const datos = {};
    try {
      CLAVES.forEach((clave) => {
        const valor = localStorage.getItem(clave);
        if (valor) datos[clave] = valor;
      });
    } catch (e) {
      /* sin acceso al almacenamiento: se muda igual, sin datos */
    }

    const partes = [];
    if (Object.keys(datos).length) {
      const codificado = aBase64Url(JSON.stringify(datos));
      if (codificado.length <= MAXIMO) partes.push('migrar=' + codificado);
    }
    const g = leerHash().g;
    if (g) partes.push('g=' + g);

    location.replace(NUEVA + ruta + location.search + (partes.length ? '#' + partes.join('&') : ''));
    return;
  }

  // ===== En la dirección nueva: copiar los datos que llegaron =====
  const params = leerHash();
  if (!('migrar' in params)) return;

  try {
    const yaTieneDatos = localStorage.getItem(MARCA) || CLAVES.some((clave) => localStorage.getItem(clave));
    if (!yaTieneDatos) {
      const datos = JSON.parse(deBase64Url(params.migrar));
      if (datos && typeof datos === 'object') {
        CLAVES.forEach((clave) => {
          const valor = datos[clave];
          if (typeof valor !== 'string' || valor.length > MAXIMO) return;
          try {
            JSON.parse(valor); // solo JSON válido; cada página valida el contenido al leerlo
            localStorage.setItem(clave, valor);
          } catch (e) {
            /* valor inválido: se ignora */
          }
        });
      }
      localStorage.setItem(MARCA, new Date().toISOString());
    }
  } catch (e) {
    /* datos dañados o sin almacenamiento: la app arranca normal */
  }

  // Sacar los datos de la barra de direcciones; si venía un grupo, dejarlo para que entre.
  const resto = params.g ? '#g=' + params.g : '';
  history.replaceState(null, '', location.pathname + location.search + resto);
})();
