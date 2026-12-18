(function () {
  'use strict';

  // Stickers secretos: solo se guardan los hashes de los códigos (ver README).
  const STICKERS = {
    '02d35cbbbbf96b': {},
    '03b067e501f0f7': {},
    '069b4b17c0ca8a': {},
    '0775a6a49da720': {},
    '0a9cf1004156c6': {},
    '0b2281d1d1ac70': { chico: true },
    '0c1b786ce8069c': {},
    '0c78384baf2a9f': {},
    '0ede129a552a35': {},
    '13d72455287a7f': {},
    '1479025b136923': {},
    '18a2d7d80cd701': {},
    '1b0432a7547144': {},
    '1d440844e73f14': {},
  };
  const rutaSticker = (hash) => `../img/s/${hash}.webp`;

  // Formaciones por cantidad de jugadores, para el equipo de abajo (y en % de la cancha).
  // El primero es el arquero. El equipo de arriba usa las mismas, espejadas.
  const FORMACIONES = {
    1: [[50, 90]],
    2: [[50, 92], [50, 66]],
    3: [[50, 92], [30, 68], [70, 68]],
    4: [[50, 92], [28, 76], [72, 76], [50, 61]],
    5: [[50, 92], [27, 78], [73, 78], [33, 62], [67, 62]],
    6: [[50, 93], [22, 80], [78, 80], [50, 73], [30, 60], [70, 60]],
    7: [[50, 93], [18, 81], [50, 83], [82, 81], [30, 70], [70, 70], [50, 59]],
  };

  // Lugares donde aparecen las fichas nuevas (se usa el primero libre).
  const LUGARES_NUEVOS = [
    [50, 50], [28, 50], [72, 50], [50, 42], [50, 58], [28, 42], [72, 42],
    [28, 58], [72, 58], [18, 50], [82, 50], [18, 42], [82, 42], [18, 58], [82, 58],
  ];

  const LIMITE_MIN = 3;
  const LIMITE_MAX = 97;
  const UMBRAL_ARRASTRE = 6; // px antes de considerar que es un arrastre y no un toque

  const cancha = document.getElementById('cancha');
  const papelera = document.getElementById('papelera');
  const form = document.getElementById('formJugador');
  const input = document.getElementById('nombreJugador');

  // Stickers creados por el usuario: la imagen viaja dentro de la ficha (data URL).
  const MAX_PROPIAS = 12;
  const MAX_IMAGEN = 400000; // caracteres del data URL
  const imagenValida = (img) =>
    typeof img === 'string' &&
    img.length <= MAX_IMAGEN &&
    /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(img);

  let fichas = cargar();
  let zMax = 1;

  // ===== Estado =====

  function cargar() {
    const guardado = Tatan.leer('plantilla');
    if (!guardado || !Array.isArray(guardado.fichas)) return [];
    return guardado.fichas.filter((f) => {
      if (!f || typeof f.x !== 'number' || typeof f.y !== 'number') return false;
      if (f.tipo === 'sticker') return Boolean(STICKERS[f.hash]);
      if (f.tipo === 'propia') return imagenValida(f.img);
      return f.tipo === 'texto' && typeof f.texto === 'string';
    });
  }

  function guardar() {
    Tatan.guardar('plantilla', { fichas });
  }

  const limitar = (v) => Math.min(LIMITE_MAX, Math.max(LIMITE_MIN, v));

  // Márgenes (en %) para que la ficha no quede cortada por el borde de la cancha.
  // Los stickers tienen bordes transparentes, así que pueden acercarse más.
  function margenes(el) {
    const factor = el.classList.contains('ficha-sticker') ? 0.7 : 1;
    const ancho = cancha.clientWidth || 1;
    const alto = cancha.clientHeight || 1;
    return [
      Math.max(LIMITE_MIN, ((el.offsetWidth / 2) * factor * 100) / ancho),
      Math.max(LIMITE_MIN, ((el.offsetHeight / 2) * factor * 100) / alto),
    ];
  }

  const entre = (v, margen) => Math.min(100 - margen, Math.max(margen, v));

  function nuevaFicha(texto, color, x, y) {
    const hash = Tatan.hash(texto);
    if (STICKERS[hash]) return { id: Tatan.id(), tipo: 'sticker', hash, x, y };
    const guardado = stickerPorNombre(texto);
    if (guardado) return { id: Tatan.id(), tipo: 'propia', img: guardado.img, x, y };
    return { id: Tatan.id(), tipo: 'texto', texto: texto.trim().slice(0, 20), color, x, y };
  }

  function lugarLibre() {
    const ocupado = ([x, y]) => fichas.some((f) => Math.abs(f.x - x) < 9 && Math.abs(f.y - y) < 5);
    const libre = LUGARES_NUEVOS.find((p) => !ocupado(p));
    if (libre) return libre;
    return [limitar(50 + (Math.random() - 0.5) * 60), limitar(50 + (Math.random() - 0.5) * 30)];
  }

  // ===== Render =====

  function posicionar(el, f) {
    el.style.left = f.x + '%';
    el.style.top = f.y + '%';
  }

  function crearElemento(f) {
    const el = document.createElement('div');
    el.dataset.id = f.id;
    el.tabIndex = 0;

    if (f.tipo === 'sticker' || f.tipo === 'propia') {
      const chico = f.tipo === 'sticker' && STICKERS[f.hash].chico;
      el.className = 'ficha ficha-sticker' + (chico ? ' chico' : '');
      el.setAttribute('aria-label', f.tipo === 'propia' ? 'Sticker propio' : 'Sticker');
      const img = document.createElement('img');
      img.src = f.tipo === 'propia' ? f.img : rutaSticker(f.hash);
      img.alt = '';
      img.draggable = false;
      el.appendChild(img);
    } else {
      el.className = 'ficha ficha-texto equipo-' + (f.color === 'b' ? 'b' : 'a');
      el.textContent = f.texto;
      el.title = f.texto;
      el.setAttribute('aria-label', 'Ficha ' + f.texto);
    }

    el.style.zIndex = ++zMax;
    posicionar(el, f);
    hacerArrastrable(el, f);
    hacerAccesibleConTeclado(el, f);
    return el;
  }

  function render() {
    cancha.querySelectorAll('.ficha').forEach((el) => el.remove());
    zMax = 1;
    fichas.forEach((f) => cancha.appendChild(crearElemento(f)));
  }

  function agregar(f) {
    fichas.push(f);
    cancha.appendChild(crearElemento(f));
    guardar();
  }

  function borrar(f, el) {
    const posicion = fichas.indexOf(f);
    if (posicion === -1) return;
    fichas.splice(posicion, 1);
    el.remove();
    guardar();
    Tatan.toast('Ficha borrada', {
      accion: 'Deshacer',
      alHacer: () => {
        fichas.splice(posicion, 0, f);
        render();
        guardar();
      },
    });
  }

  function cambiarColor(f, el) {
    if (f.tipo !== 'texto') return;
    f.color = f.color === 'b' ? 'a' : 'b';
    el.classList.toggle('equipo-a', f.color === 'a');
    el.classList.toggle('equipo-b', f.color === 'b');
    guardar();
  }

  function traerAlFrente(f, el) {
    const posicion = fichas.indexOf(f);
    if (posicion !== -1 && posicion !== fichas.length - 1) {
      fichas.splice(posicion, 1);
      fichas.push(f);
    }
    el.style.zIndex = ++zMax;
  }

  // ===== Arrastre (mouse y touch con pointer events) =====

  function sobre(elemento, ev) {
    if (elemento.hidden) return false;
    const r = elemento.getBoundingClientRect();
    return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
  }

  function hacerArrastrable(el, f) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();

      const rect = cancha.getBoundingClientRect();
      // distancia entre el puntero y el centro de la ficha, para que no "salte"
      const dx = e.clientX - (rect.left + (f.x / 100) * rect.width);
      const dy = e.clientY - (rect.top + (f.y / 100) * rect.height);
      const inicioX = e.clientX;
      const inicioY = e.clientY;
      const [mx, my] = margenes(el);
      let arrastrando = false;

      traerAlFrente(f, el);
      el.setPointerCapture(e.pointerId);

      const mover = (ev) => {
        if (!arrastrando) {
          if (Math.hypot(ev.clientX - inicioX, ev.clientY - inicioY) < UMBRAL_ARRASTRE) return;
          arrastrando = true;
          el.classList.add('arrastrando');
          papelera.hidden = false;
        }
        f.x = entre(((ev.clientX - dx - rect.left) / rect.width) * 100, mx);
        f.y = entre(((ev.clientY - dy - rect.top) / rect.height) * 100, my);
        posicionar(el, f);
        papelera.classList.toggle('activa', sobre(papelera, ev));
      };

      const soltar = (ev) => {
        el.removeEventListener('pointermove', mover);
        el.removeEventListener('pointerup', soltar);
        el.removeEventListener('pointercancel', soltar);
        el.classList.remove('arrastrando');

        const alTacho = arrastrando && ev.type === 'pointerup' && sobre(papelera, ev);
        papelera.hidden = true;
        papelera.classList.remove('activa');

        if (alTacho) {
          borrar(f, el);
        } else if (!arrastrando && ev.type === 'pointerup') {
          cambiarColor(f, el);
        } else {
          guardar();
        }
      };

      el.addEventListener('pointermove', mover);
      el.addEventListener('pointerup', soltar);
      el.addEventListener('pointercancel', soltar);
    });
  }

  // Flechas mueven, Enter/Espacio cambia el color, Supr borra.
  function hacerAccesibleConTeclado(el, f) {
    el.addEventListener('keydown', (e) => {
      const paso = e.shiftKey ? 5 : 2;
      const movimientos = {
        ArrowLeft: [-paso, 0],
        ArrowRight: [paso, 0],
        ArrowUp: [0, -paso],
        ArrowDown: [0, paso],
      };
      if (movimientos[e.key]) {
        e.preventDefault();
        const [mx, my] = margenes(el);
        f.x = entre(f.x + movimientos[e.key][0], mx);
        f.y = entre(f.y + movimientos[e.key][1], my);
        posicionar(el, f);
        guardar();
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        cambiarColor(f, el);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        borrar(f, el);
      }
    });
  }

  // ===== Importar equipos del Divisor =====

  function posicionesEquipo(cantidad, arriba) {
    const base = FORMACIONES[Math.min(cantidad, 7)] || [];
    const posiciones = [];
    for (let i = 0; i < cantidad; i++) {
      let p = base[i];
      if (!p) {
        // más de 7: los que sobran van a los costados
        const extra = i - base.length;
        p = [extra % 2 === 0 ? 17 : 83, 56 + Math.floor(extra / 2) * 8];
      }
      posiciones.push(arriba ? [p[0], 100 - p[1]] : p);
    }
    return posiciones;
  }

  function importarEquipos() {
    const params = new URLSearchParams(location.search);
    if (!params.has('importar')) return;
    // que recargar la página no vuelva a importar
    history.replaceState(null, '', location.pathname);

    const equipos = Tatan.leer('equipos');
    if (!equipos || !Array.isArray(equipos.a) || !Array.isArray(equipos.b)) return;

    fichas = [];
    const colocar = (nombres, color, arriba) => {
      posicionesEquipo(nombres.length, arriba).forEach(([x, y], i) => {
        fichas.push(nuevaFicha(nombres[i], color, x, limitar(y)));
      });
    };
    colocar(equipos.a, 'a', true);
    colocar(equipos.b, 'b', false);
    guardar();
    Tatan.toast('Equipos cargados en la cancha');
  }

  // ===== Exportar como imagen (canvas propio: sin librerías, funciona offline) =====

  function rectRedondeado(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function recortarTexto(ctx, texto, anchoMax) {
    if (ctx.measureText(texto).width <= anchoMax) return texto;
    let t = texto;
    while (t.length > 1 && ctx.measureText(t + '…').width > anchoMax) t = t.slice(0, -1);
    return t + '…';
  }

  function dibujarCancha(ctx, W, H) {
    const css = getComputedStyle(document.documentElement);
    const c1 = css.getPropertyValue('--cesped-1').trim() || '#2e7d32';
    const c2 = css.getPropertyValue('--cesped-2').trim() || '#2a7330';
    const k = W / 420; // escala respecto de una cancha de 420px de ancho

    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = i % 2 === 0 ? c1 : c2;
      ctx.fillRect(0, (i * H) / 10, W, H / 10 + 1);
    }

    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 8 * k; // la mitad queda afuera del lienzo: se ve como 4px
    ctx.strokeRect(0, 0, W, H);

    ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.moveTo(0, H / 2);
    ctx.lineTo(W, H / 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(W / 2, H / 2, W * 0.11 - k, 0, Math.PI * 2);
    ctx.stroke();

    const anchoArea = W * 0.55;
    const altoArea = H * 0.16;
    const xArea = (W - anchoArea) / 2;
    const m = k; // mitad del grosor de línea
    ctx.beginPath();
    ctx.moveTo(xArea + m, 0);
    ctx.lineTo(xArea + m, altoArea - m);
    ctx.lineTo(xArea + anchoArea - m, altoArea - m);
    ctx.lineTo(xArea + anchoArea - m, 0);
    ctx.moveTo(xArea + m, H);
    ctx.lineTo(xArea + m, H - altoArea + m);
    ctx.lineTo(xArea + anchoArea - m, H - altoArea + m);
    ctx.lineTo(xArea + anchoArea - m, H);
    ctx.stroke();
  }

  function dibujarFichas(ctx, W, H) {
    const css = getComputedStyle(document.documentElement);
    const colores = {
      a: [css.getPropertyValue('--equipo-a').trim(), css.getPropertyValue('--equipo-a-texto').trim()],
      b: [css.getPropertyValue('--equipo-b').trim(), css.getPropertyValue('--equipo-b-texto').trim()],
    };
    const fs = W * 0.034;
    const fuente = getComputedStyle(document.body).fontFamily;

    fichas.forEach((f) => {
      const cx = (f.x / 100) * W;
      const cy = (f.y / 100) * H;
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;

      if (f.tipo === 'sticker' || f.tipo === 'propia') {
        const img = cancha.querySelector(`[data-id="${f.id}"] img`);
        if (img && img.complete && img.naturalWidth) {
          const lado = W * (f.tipo === 'sticker' && STICKERS[f.hash].chico ? 0.095 : 0.22);
          const escala = Math.min(lado / img.naturalWidth, lado / img.naturalHeight);
          const w = img.naturalWidth * escala;
          const h = img.naturalHeight * escala;
          ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
        }
      } else {
        const [fondo, texto] = colores[f.color === 'b' ? 'b' : 'a'];
        ctx.font = `700 ${fs}px ${fuente}`;
        const padding = 0.9 * fs;
        const etiqueta = recortarTexto(ctx, f.texto, W * 0.32 - 2 * padding);
        const w = ctx.measureText(etiqueta).width + 2 * padding;
        const h = 2.1 * fs;
        ctx.fillStyle = fondo;
        rectRedondeado(ctx, cx - w / 2, cy - h / 2, w, h, h / 2);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = texto;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(etiqueta, cx, cy + fs * 0.05);
      }
      ctx.restore();
    });

    ctx.font = `600 ${W * 0.026}px ${fuente}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('TatanTatan', W - W * 0.03, H - W * 0.02);
  }

  function dataUrlABlob(dataUrl) {
    const [cabecera, datos] = dataUrl.split(',');
    const tipo = cabecera.match(/:(.*?);/)[1];
    const binario = atob(datos);
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    return new Blob([bytes], { type: tipo });
  }

  function exportar() {
    if (!fichas.length) {
      Tatan.toast('Agregá jugadores antes de exportar');
      return;
    }
    const W = 1080;
    const H = 1620;
    const lienzo = document.createElement('canvas');
    lienzo.width = W;
    lienzo.height = H;
    const ctx = lienzo.getContext('2d');
    dibujarCancha(ctx, W, H);
    dibujarFichas(ctx, W, H);

    let blob;
    try {
      // Sincrónico a propósito: el menú de compartir del celu exige
      // que se llame dentro del mismo toque del usuario.
      blob = dataUrlABlob(lienzo.toDataURL('image/png'));
    } catch (e) {
      Tatan.toast('No se pudo generar la imagen');
      return;
    }
    Tatan.compartirArchivo(blob, 'plantilla.png', 'Plantilla TatanTatan');
  }

  // ===== Eventos =====

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const nombre = input.value.trim();
    if (!nombre) return;
    const [x, y] = lugarLibre();
    agregar(nuevaFicha(nombre, 'a', x, y));
    input.value = '';
  });

  document.getElementById('btnLimpiar').addEventListener('click', () => {
    if (!fichas.length) return;
    if (!confirm('¿Borrar todas las fichas de la cancha?')) return;
    fichas = [];
    render();
    guardar();
  });

  document.getElementById('btnExportar').addEventListener('click', exportar);

  // ===== Stickers guardados (del grupo o de este celu) =====
  // Con grupo: se guardan en la base de datos, cifrados, y los ve todo el grupo.
  // Sin grupo: quedan en este celu.

  const MAX_GUARDADOS = 40;
  const bandeja = document.getElementById('bandeja');
  const bandejaLista = document.getElementById('bandejaLista');
  const bandejaVacia = document.getElementById('bandejaVacia');
  const btnEditarBandeja = document.getElementById('btnEditarBandeja');
  let guardados = []; // [{ id, nombre, img, pendiente }]
  let editandoBandeja = false;
  let grupo = null; // { codigo, nombre, yo, gid, clave }

  function grupoDeEsteCelu() {
    const d = Tatan.leer('divisor');
    if (!d || !Array.isArray(d.grupos)) return null;
    const g = d.grupos.find((x) => x && typeof x.codigo === 'string' && x.codigo === d.grupoActivo);
    return g ? { codigo: g.codigo, nombre: String(g.nombre || 'Grupo'), yo: typeof g.yo === 'string' ? g.yo : null } : null;
  }

  const limpiarGuardado = (x) =>
    x && typeof x.id === 'string' && imagenValida(x.img)
      ? { id: x.id, nombre: typeof x.nombre === 'string' ? x.nombre.trim().slice(0, 20) : '', img: x.img, pendiente: Boolean(x.pendiente) }
      : null;

  function stickerPorNombre(texto) {
    const clave = Tatan.normalizar(texto);
    return clave ? guardados.find((g) => g.nombre && Tatan.normalizar(g.nombre) === clave) : null;
  }

  function renderBandeja() {
    bandeja.hidden = false;
    document.getElementById('tituloBandeja').textContent = grupo ? `Stickers de ${grupo.nombre}` : 'Mis stickers (en este celu)';
    btnEditarBandeja.hidden = !guardados.length;
    btnEditarBandeja.textContent = editandoBandeja ? 'Listo' : 'Editar';
    bandejaVacia.hidden = guardados.length > 0;
    bandejaVacia.textContent = grupo
      ? 'Los stickers que crees quedan acá para todo el grupo.'
      : 'Los stickers que crees quedan acá, en este celu.';
    bandejaLista.replaceChildren(
      ...guardados.map((g) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sticker-guardado' + (g.pendiente ? ' pendiente' : '');
        b.dataset.id = g.id;
        b.setAttribute('aria-label', (editandoBandeja ? 'Borrar sticker ' : 'Poner sticker ') + (g.nombre || ''));
        b.title = g.pendiente ? 'Se sube cuando haya conexión' : g.nombre || '';
        const img = document.createElement('img');
        img.src = g.img;
        img.alt = '';
        b.appendChild(img);
        if (g.nombre) {
          const n = document.createElement('span');
          n.className = 'nombre-clave';
          n.textContent = g.nombre;
          b.appendChild(n);
        }
        if (editandoBandeja) {
          const x = document.createElement('span');
          x.className = 'borrar';
          x.textContent = '✕';
          x.setAttribute('aria-hidden', 'true');
          b.appendChild(x);
        }
        return b;
      })
    );
  }

  function ponerGuardado(g) {
    if (propiasEnCancha() >= MAX_PROPIAS) {
      Tatan.toast(`Ya hay ${MAX_PROPIAS} stickers propios: sacá alguno de la cancha`);
      return;
    }
    const [x, y] = lugarLibre();
    agregar({ id: Tatan.id(), tipo: 'propia', img: g.img, x, y });
    verCancha();
  }

  // Los stickers se crean y eligen debajo de la cancha: al ponerlos, se vuelve a mostrar.
  function verCancha() {
    const r = cancha.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) cancha.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const errorBase = (e) =>
    Tatan.toast('No se pudo guardar en el grupo' + (e && e.code === 'permission-denied' ? ' (falta actualizar las reglas de Firebase)' : '') + '.');

  function guardarEnBandeja(sticker) {
    if (guardados.length >= MAX_GUARDADOS) {
      Tatan.toast(`Ya hay ${MAX_GUARDADOS} stickers guardados: borrá alguno para guardar más`);
      return;
    }
    if (grupo) {
      TatanDB.guardarSticker(grupo.gid, grupo.clave, sticker, grupo.yo, errorBase).catch(errorBase);
      return;
    }
    const nuevo = { id: Tatan.id(), nombre: sticker.nombre, img: sticker.img };
    const anterior = guardados;
    guardados = [nuevo, ...guardados];
    Tatan.guardar('stickers', guardados.map(({ id, nombre, img }) => ({ id, nombre, img })));
    const ok = (Tatan.leer('stickers') || []).some((x) => x.id === nuevo.id);
    if (!ok) {
      guardados = anterior;
      Tatan.toast('No hay más lugar en este celu para guardar stickers');
    }
    renderBandeja();
  }

  function borrarGuardado(g) {
    if (grupo) {
      const { gid, clave, yo } = grupo;
      TatanDB.borrarSticker(gid, g.id).catch(errorBase);
      Tatan.toast('Sticker borrado del grupo', {
        accion: 'Deshacer',
        alHacer: () => TatanDB.guardarSticker(gid, clave, { nombre: g.nombre, img: g.img }, yo, errorBase),
      });
      return;
    }
    const posicion = guardados.indexOf(g);
    guardados = guardados.filter((x) => x !== g);
    Tatan.guardar('stickers', guardados.map(({ id, nombre, img }) => ({ id, nombre, img })));
    renderBandeja();
    Tatan.toast('Sticker borrado', {
      accion: 'Deshacer',
      alHacer: () => {
        guardados.splice(posicion, 0, g);
        Tatan.guardar('stickers', guardados.map(({ id, nombre, img }) => ({ id, nombre, img })));
        renderBandeja();
      },
    });
  }

  bandejaLista.addEventListener('click', (e) => {
    const b = e.target.closest('.sticker-guardado');
    const g = b && guardados.find((x) => x.id === b.dataset.id);
    if (!g) return;
    if (editandoBandeja) borrarGuardado(g);
    else ponerGuardado(g);
  });

  btnEditarBandeja.addEventListener('click', () => {
    editandoBandeja = !editandoBandeja;
    renderBandeja();
  });

  async function iniciarBandeja() {
    const g = grupoDeEsteCelu();
    if (g && window.TatanDB && TatanDB.disponible()) {
      try {
        const { gid, clave } = await TatanDB.codigoAClave(g.codigo);
        grupo = { ...g, gid, clave };
        renderBandeja();
        let avisado = false;
        TatanDB.escucharStickers(
          gid,
          clave,
          (lista) => {
            guardados = lista.map(limpiarGuardado).filter(Boolean).slice(0, MAX_GUARDADOS * 2);
            if (editandoBandeja && !guardados.length) editandoBandeja = false;
            renderBandeja();
          },
          (e) => {
            if (avisado) return;
            avisado = true;
            Tatan.toast(
              e && e.code === 'permission-denied'
                ? 'No se pudieron leer los stickers del grupo (falta actualizar las reglas de Firebase).'
                : 'No se pudieron cargar los stickers del grupo. Revisá la conexión.'
            );
          }
        );
        return;
      } catch (e) {
        grupo = null; // sin el grupo, quedan los del celu
      }
    }
    guardados = (Tatan.leer('stickers') || []).map(limpiarGuardado).filter(Boolean).slice(0, MAX_GUARDADOS);
    renderBandeja();
  }

  // ===== Crear sticker =====

  const hoja = document.getElementById('hojaSticker');
  const archivo = document.getElementById('archivoSticker');
  const previa = document.getElementById('previaSticker');
  const estadoSticker = document.getElementById('estadoSticker');
  const ayudaForma = document.getElementById('ayudaForma');
  const chkBorde = document.getElementById('bordeSticker');
  const inputTexto = document.getElementById('textoSticker');
  const btnPoner = document.getElementById('btnPonerSticker');
  let edicion = null; // { prep, opciones, resultado, turno }

  const propiasEnCancha = () => fichas.filter((f) => f.tipo === 'propia').length;

  function mostrarEstado(texto) {
    estadoSticker.hidden = !texto;
    estadoSticker.textContent = texto || '';
  }

  function opcionesActuales() {
    const forma = (hoja.querySelector('input[name="forma"]:checked') || {}).value || 'tal-cual';
    return { forma, borde: chkBorde.checked, texto: inputTexto.value };
  }

  async function redibujar() {
    if (!edicion) return;
    const turno = ++edicion.turno;
    const opciones = opcionesActuales();
    btnPoner.disabled = true;
    if (opciones.forma === 'persona' && !edicion.prep.mascara) mostrarEstado('Recortando… (la primera vez tarda un poco más)');
    try {
      const c = await TatanSticker.componer(edicion.prep, opciones);
      if (!edicion || turno !== edicion.turno) return;
      previa.width = c.width;
      previa.height = c.height;
      previa.getContext('2d').drawImage(c, 0, 0);
      edicion.resultado = c;
      mostrarEstado('');
      btnPoner.disabled = false;
    } catch (e) {
      if (!edicion || turno !== edicion.turno) return;
      if (opciones.forma === 'persona') {
        const sinPersona = e && e.message === 'sin-persona';
        Tatan.toast(sinPersona ? 'No encontré a nadie en la foto: probá con Círculo' : 'No se pudo recortar (¿sin conexión?). Probá con Círculo');
        hoja.querySelector('input[value="circulo"]').checked = true;
        redibujar();
      } else {
        mostrarEstado('');
        Tatan.toast('No se pudo usar esa imagen');
      }
    }
  }

  async function abrirEditor(blob) {
    if (propiasEnCancha() >= MAX_PROPIAS) {
      Tatan.toast(`Ya hay ${MAX_PROPIAS} stickers propios: sacá alguno de la cancha`);
      return;
    }
    let prep;
    try {
      prep = await TatanSticker.preparar(blob);
    } catch (e) {
      Tatan.toast('No se pudo usar esa imagen');
      return;
    }
    edicion = { prep, turno: 0, resultado: null };
    // Un sticker de WhatsApp ya viene recortado; una foto arranca recortando a la persona.
    hoja.querySelector(`input[value="${prep.transparente ? 'tal-cual' : 'persona'}"]`).checked = true;
    chkBorde.checked = !prep.transparente;
    inputTexto.value = '';
    document.getElementById('nombreSticker').value = '';
    document.getElementById('guardarSticker').checked = true;
    document.getElementById('textoGuardar').textContent = grupo ? `Guardar en ${grupo.nombre}` : 'Guardar en este celu';
    document.getElementById('ayudaGuardar').textContent = grupo
      ? 'Todo el grupo lo va a ver en su Plantilla. Con nombre clave, escribiéndolo aparece el sticker.'
      : 'Queda en tus stickers para volver a usarlo. Con nombre clave, escribiéndolo aparece el sticker.';
    ayudaForma.textContent = prep.transparente
      ? 'La imagen ya tiene el fondo transparente, como los stickers de WhatsApp.'
      : 'El recorte automático funciona mejor con personas. Para objetos o mascotas, usá Círculo.';
    hoja.hidden = false;
    const ctx = previa.getContext('2d');
    ctx.clearRect(0, 0, previa.width, previa.height);
    redibujar();
  }

  function cerrarEditor() {
    hoja.hidden = true;
    edicion = null;
    archivo.value = '';
    mostrarEstado('');
  }

  function ponerEnCancha() {
    if (!edicion || !edicion.resultado) return;
    const img = TatanSticker.aDataURL(edicion.resultado);
    if (!imagenValida(img)) {
      Tatan.toast('El sticker quedó muy pesado. Probá sin texto o con Círculo');
      return;
    }
    const [x, y] = lugarLibre();
    const f = { id: Tatan.id(), tipo: 'propia', img, x, y };
    agregar(f);
    const guardado = Tatan.leer('plantilla');
    if (!guardado || !guardado.fichas || !guardado.fichas.some((g) => g.id === f.id)) {
      // no entró en el almacenamiento del celu: no lo dejamos a medias
      fichas = fichas.filter((g) => g !== f);
      render();
      guardar();
      Tatan.toast('No hay más lugar en este celu: sacá algún sticker de la cancha');
      return;
    }
    if (document.getElementById('guardarSticker').checked) {
      guardarEnBandeja({ nombre: document.getElementById('nombreSticker').value.trim().slice(0, 20), img });
    }
    cerrarEditor();
    verCancha();
  }

  document.getElementById('btnCrearSticker').addEventListener('click', () => {
    if (propiasEnCancha() >= MAX_PROPIAS) {
      Tatan.toast(`Ya hay ${MAX_PROPIAS} stickers propios: sacá alguno de la cancha`);
      return;
    }
    archivo.click();
  });
  archivo.addEventListener('change', () => archivo.files[0] && abrirEditor(archivo.files[0]));
  hoja.querySelectorAll('input[name="forma"]').forEach((r) => r.addEventListener('change', redibujar));
  chkBorde.addEventListener('change', redibujar);
  let esperaTexto;
  inputTexto.addEventListener('input', () => {
    clearTimeout(esperaTexto);
    esperaTexto = setTimeout(redibujar, 250);
  });
  btnPoner.addEventListener('click', ponerEnCancha);
  document.getElementById('btnCancelarSticker').addEventListener('click', cerrarEditor);
  document.getElementById('btnCerrarSticker').addEventListener('click', cerrarEditor);
  hoja.addEventListener('click', (e) => e.target === hoja && cerrarEditor());
  document.addEventListener('keydown', (e) => e.key === 'Escape' && !hoja.hidden && cerrarEditor());

  // En la compu: pegar (Ctrl+V) o arrastrar una imagen a la cancha.
  const imagenDe = (lista) => Array.from(lista || []).find((x) => x.type && x.type.startsWith('image/'));
  document.addEventListener('paste', (e) => {
    if (!hoja.hidden || (e.target && e.target.matches && e.target.matches('input, textarea'))) return;
    const item = imagenDe(e.clipboardData && e.clipboardData.items);
    if (!item) return;
    e.preventDefault();
    abrirEditor(item.getAsFile());
  });
  cancha.addEventListener('dragover', (e) => {
    if (!Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
    cancha.classList.add('soltando');
  });
  cancha.addEventListener('dragleave', () => cancha.classList.remove('soltando'));
  cancha.addEventListener('drop', (e) => {
    cancha.classList.remove('soltando');
    const f = imagenDe(e.dataTransfer.files);
    if (!f) return;
    e.preventDefault();
    abrirEditor(f);
  });

  // ===== Inicio =====
  importarEquipos();
  render();
  iniciarBandeja();
})();
