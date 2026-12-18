/* ===== Base de datos de TatanTatan (Firebase Firestore) =====
   - Cada grupo vive en grupos/{gid}. gid y la clave de cifrado salen del código del grupo
     (PBKDF2): sin el código no se puede encontrar ni leer el grupo.
   - Nombres y niveles van cifrados (AES-GCM). En Firebase solo quedan ids y datos ilegibles.
   - Firebase se carga recién cuando se usa un grupo, y funciona sin señal: lee lo último
     guardado y envía lo que se cambió cuando vuelve la conexión. */
(function () {
  'use strict';

  const VERSION_SDK = '13.3.0';
  const BASE_SDK = `https://www.gstatic.com/firebasejs/${VERSION_SDK}/`;

  // Configuración pública del proyecto (no es secreta: lo que protege los datos son las reglas).
  const CONFIG = {
    apiKey: 'AIzaSyAdxWIDkRC2rmGwmPttwCzEdvN2cC1-tFw',
    authDomain: 'tatantatan.firebaseapp.com',
    projectId: 'tatantatan',
    storageBucket: 'tatantatan.firebasestorage.app',
    messagingSenderId: '574260766683',
    appId: '1:574260766683:web:f834e5c1e8eeb26d88a9fe',
  };

  // Para pruebas locales: http://localhost…/Divisor.html?emulador
  const EMULADOR =
    (location.hostname === 'localhost' || location.hostname === '127.0.0.1') &&
    new URLSearchParams(location.search).has('emulador');
  const CONFIG_EMULADOR = { apiKey: 'demo-clave', projectId: 'demo-tatan', authDomain: 'demo-tatan.firebaseapp.com', appId: 'demo' };

  const SAL = 'tatantatan-grupos-v1';
  const ITERACIONES = 150000;
  const codificar = new TextEncoder();
  const decodificar = new TextDecoder();

  function disponible() {
    return Boolean((CONFIG || EMULADOR) && window.crypto && crypto.subtle);
  }

  // ===== Conexión =====
  let conexion = null;

  function iniciar() {
    if (conexion) return conexion;
    conexion = (async () => {
      const [app, auth, fs] = await Promise.all([
        import(BASE_SDK + 'firebase-app.js'),
        import(BASE_SDK + 'firebase-auth.js'),
        import(BASE_SDK + 'firebase-firestore.js'),
      ]);
      const aplicacion = app.initializeApp(EMULADOR ? CONFIG_EMULADOR : CONFIG);
      let db;
      try {
        db = fs.initializeFirestore(aplicacion, {
          localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
        });
      } catch (e) {
        db = fs.getFirestore(aplicacion); // navegador sin IndexedDB: sigue andando, sin copia offline
      }
      // Sin el "resolver" de ventanas emergentes: el login anónimo no lo usa y así no se
      // descarga la librería extra de apis.google.com en cada apertura.
      const sesion = auth.initializeAuth(aplicacion, {
        persistence: [auth.indexedDBLocalPersistence, auth.browserLocalPersistence],
      });
      if (EMULADOR) {
        fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
        auth.connectAuthEmulator(sesion, 'http://127.0.0.1:9099', { disableWarnings: true });
      }
      await sesion.authStateReady();
      if (!sesion.currentUser) await auth.signInAnonymously(sesion);
      return { fs, db };
    })();
    conexion.catch(() => {
      conexion = null; // se puede reintentar (p. ej. la primera vez sin señal)
    });
    return conexion;
  }

  // ===== Código → id del grupo + clave =====
  const derivadas = new Map();

  function aHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function aBase64(bytes) {
    let s = '';
    bytes.forEach((b) => (s += String.fromCharCode(b)));
    return btoa(s);
  }

  const deBase64 = (texto) => Uint8Array.from(atob(texto), (c) => c.charCodeAt(0));

  async function codigoAClave(codigo) {
    const normal = Tatan.normalizar(codigo);
    if (derivadas.has(normal)) return derivadas.get(normal);
    const base = await crypto.subtle.importKey('raw', codificar.encode(normal), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: codificar.encode(SAL), iterations: ITERACIONES, hash: 'SHA-256' },
        base,
        512
      )
    );
    const resultado = {
      gid: aHex(bits.slice(0, 32)),
      clave: await crypto.subtle.importKey('raw', bits.slice(32), 'AES-GCM', false, ['encrypt', 'decrypt']),
    };
    derivadas.set(normal, resultado);
    return resultado;
  }

  async function cifrar(clave, objeto) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const datos = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, clave, codificar.encode(JSON.stringify(objeto)));
    return { iv: aBase64(iv), datos: aBase64(new Uint8Array(datos)) };
  }

  async function descifrar(clave, cifrado) {
    try {
      const plano = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deBase64(cifrado.iv) }, clave, deBase64(cifrado.datos));
      return JSON.parse(decodificar.decode(plano));
    } catch (e) {
      return null;
    }
  }

  // ===== Código sugerido: fácil de dictar =====
  const PALABRAS = [
    'rabona', 'potrero', 'gambeta', 'tunel', 'taco', 'chilena', 'golazo', 'tribuna', 'pelota', 'arco',
    'botin', 'corner', 'pibe', 'crack', 'lujo', 'enganche', 'volante', 'libero', 'puntero', 'palomita',
    'sombrerito', 'bicicleta', 'globito', 'barrera', 'penal', 'zurda', 'cabezazo', 'pared', 'contra', 'tapada',
    'atajada', 'hinchada', 'bombo', 'clasico', 'picado', 'canchita', 'camiseta', 'pechera', 'silbato', 'referi',
    'tarjeta', 'vestuario', 'alambrado', 'pique', 'garra', 'aguante', 'travesano', 'red', 'tiro', 'pase',
    'centro', 'lateral', 'cancha', 'redonda', 'gol', 'empate', 'goleada', 'remate', 'tijera', 'vaselina',
    'caramelo', 'pisada', 'cambio', 'capitan',
  ];

  function generarCodigo() {
    const azar = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
    let codigo = '';
    while (codigo.length < 10) {
      codigo = `${PALABRAS[azar(PALABRAS.length)]}-${PALABRAS[azar(PALABRAS.length)]}-${10 + azar(90)}`;
    }
    return codigo;
  }

  // ===== Grupos =====
  const refGrupo = (c, gid) => c.fs.doc(c.db, 'grupos', gid);

  /** Devuelve { gid, clave, datos } o null si no hay grupo con ese código. */
  async function buscarGrupo(codigo) {
    const c = await iniciar();
    const { gid, clave } = await codigoAClave(codigo);
    const snap = await c.fs.getDoc(refGrupo(c, gid));
    if (!snap.exists()) return null;
    const datos = await descifrar(clave, snap.data().cifrado);
    return datos ? { gid, clave, datos } : null;
  }

  /** Crea el grupo; falla con error "en-uso" si ese código ya tiene grupo. */
  async function crearGrupo(codigo, datos) {
    const c = await iniciar();
    const { gid, clave } = await codigoAClave(codigo);
    const cifrado = await cifrar(clave, datos);
    const ref = refGrupo(c, gid);
    await c.fs.runTransaction(c.db, async (tx) => {
      const actual = await tx.get(ref);
      if (actual.exists()) throw new Error('en-uso');
      tx.set(ref, { v: 1, cifrado, creado: c.fs.serverTimestamp(), actualizado: c.fs.serverTimestamp() });
    });
    return { gid, clave };
  }

  /** Avisa cada vez que cambia el grupo (también los cambios propios, al instante). */
  function escucharGrupo(gid, clave, alCambiar, alFallar) {
    let cancelar = null;
    let activo = true;
    iniciar()
      .then((c) => {
        if (!activo) return;
        cancelar = c.fs.onSnapshot(
          refGrupo(c, gid),
          async (snap) => {
            const info = { desdeCache: snap.metadata.fromCache };
            if (!snap.exists()) return alCambiar(null, info);
            const datos = await descifrar(clave, snap.data().cifrado);
            if (activo) alCambiar(datos, info);
          },
          alFallar
        );
      })
      .catch(alFallar);
    return () => {
      activo = false;
      if (cancelar) cancelar();
    };
  }

  async function guardarGrupo(gid, clave, datos) {
    const c = await iniciar();
    const cifrado = await cifrar(clave, datos);
    return c.fs.updateDoc(refGrupo(c, gid), { cifrado, actualizado: c.fs.serverTimestamp() });
  }

  // ===== Partidos y asistencia =====
  const colPartidos = (c, gid) => c.fs.collection(c.db, 'grupos', gid, 'partidos');

  function escucharPartidos(gid, alCambiar, alFallar) {
    let cancelar = null;
    let activo = true;
    iniciar()
      .then((c) => {
        if (!activo) return;
        const consulta = c.fs.query(colPartidos(c, gid), c.fs.orderBy('fecha', 'desc'), c.fs.limit(10));
        cancelar = c.fs.onSnapshot(
          consulta,
          (snap) => alCambiar(snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => !p.cancelado)),
          alFallar
        );
      })
      .catch(alFallar);
    return () => {
      activo = false;
      if (cancelar) cancelar();
    };
  }

  /** Crea el partido y devuelve su id enseguida (aunque no haya señal). */
  async function crearPartido(gid, datos) {
    const c = await iniciar();
    const ref = c.fs.doc(colPartidos(c, gid));
    c.fs
      .setDoc(ref, {
        fecha: datos.fecha,
        hora: datos.hora,
        cancha: datos.cancha,
        creadoPor: datos.creadoPor,
        creado: c.fs.serverTimestamp(),
        cancelado: false,
        equipos: null,
      })
      .catch(datos.alFallar || (() => {}));
    return ref.id;
  }

  async function cancelarPartido(gid, pid) {
    const c = await iniciar();
    return c.fs.updateDoc(c.fs.doc(colPartidos(c, gid), pid), { cancelado: true });
  }

  async function guardarEquipos(gid, pid, equipos) {
    const c = await iniciar();
    return c.fs.updateDoc(c.fs.doc(colPartidos(c, gid), pid), {
      equipos: { ...equipos, armadoEn: c.fs.serverTimestamp() },
    });
  }

  function escucharAsistencia(gid, pid, alCambiar, alFallar) {
    let cancelar = null;
    let activo = true;
    iniciar()
      .then((c) => {
        if (!activo) return;
        cancelar = c.fs.onSnapshot(
          c.fs.collection(c.db, 'grupos', gid, 'partidos', pid, 'asistencia'),
          (snap) => {
            const asistencia = {};
            snap.docs.forEach((d) => {
              const v = d.data().voy;
              if (v === true || v === false) asistencia[d.id] = { voy: v, por: d.data().por };
            });
            alCambiar(asistencia);
          },
          alFallar
        );
      })
      .catch(alFallar);
    return () => {
      activo = false;
      if (cancelar) cancelar();
    };
  }

  /** voy: true / false / null (sin responder). `por` es quién lo marcó. */
  async function marcar(gid, pid, jid, voy, por) {
    const c = await iniciar();
    return c.fs.setDoc(c.fs.doc(c.db, 'grupos', gid, 'partidos', pid, 'asistencia', jid), {
      voy,
      por,
      en: c.fs.serverTimestamp(),
    });
  }

  // ===== Stickers del grupo =====
  const colStickers = (c, gid) => c.fs.collection(c.db, 'grupos', gid, 'stickers');
  const descifrados = new Map(); // id + iv → contenido ya descifrado

  /** Avisa con la lista de stickers [{ id, nombre, img, por, pendiente }], el más nuevo primero. */
  function escucharStickers(gid, clave, alCambiar, alFallar) {
    let cancelar = null;
    let activo = true;
    iniciar()
      .then((c) => {
        if (!activo) return;
        cancelar = c.fs.onSnapshot(
          colStickers(c, gid),
          { includeMetadataChanges: true },
          async (snap) => {
            const lista = await Promise.all(
              snap.docs.map(async (d) => {
                const datos = d.data();
                const cache = d.id + ':' + (datos.cifrado && datos.cifrado.iv);
                if (!descifrados.has(cache)) descifrados.set(cache, await descifrar(clave, datos.cifrado || {}));
                const contenido = descifrados.get(cache);
                if (!contenido) return null;
                const creado = datos.creado && datos.creado.toMillis ? datos.creado.toMillis() : Date.now();
                return { id: d.id, nombre: contenido.nombre, img: contenido.img, chico: contenido.chico === true, por: datos.por, creado, pendiente: d.metadata.hasPendingWrites };
              })
            );
            if (activo) alCambiar(lista.filter(Boolean).sort((a, b) => b.creado - a.creado));
          },
          alFallar
        );
      })
      .catch(alFallar);
    return () => {
      activo = false;
      if (cancelar) cancelar();
    };
  }

  /** Sube un sticker al grupo. Devuelve su id enseguida (sin señal se envía después). */
  async function guardarSticker(gid, clave, sticker, por, alFallar) {
    const c = await iniciar();
    const id = Tatan.id();
    const contenido = { nombre: sticker.nombre || '', img: sticker.img };
    if (sticker.chico) contenido.chico = true;
    const cifrado = await cifrar(clave, contenido);
    c.fs
      .setDoc(c.fs.doc(colStickers(c, gid), id), { v: 1, cifrado, por: por || null, creado: c.fs.serverTimestamp() })
      .catch(alFallar || (() => {}));
    return id;
  }

  async function borrarSticker(gid, sid) {
    const c = await iniciar();
    return c.fs.deleteDoc(c.fs.doc(colStickers(c, gid), sid));
  }

  window.TatanDB = {
    escucharStickers,
    guardarSticker,
    borrarSticker,
    disponible,
    iniciar,
    codigoAClave,
    generarCodigo,
    buscarGrupo,
    crearGrupo,
    escucharGrupo,
    guardarGrupo,
    escucharPartidos,
    crearPartido,
    cancelarPartido,
    guardarEquipos,
    escucharAsistencia,
    marcar,
  };
})();
