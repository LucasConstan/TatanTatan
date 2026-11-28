/* ===== Grupos: unirse, crear, partido, asistencia y equipos compartidos =====
   Usa TatanDB (comun/db.js) para la base de datos y TatanDivisor (Divisor.js) para el
   algoritmo y el estado guardado en el celu. También decide qué vista se muestra. */
(function () {
  'use strict';

  const D = window.TatanDivisor;
  const estado = D.estado;
  const $ = (id) => document.getElementById(id);
  const esc = (t) =>
    String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const VISTAS = ['vistaInicio', 'vistaCrear', 'vistaCreado', 'vistaQuien', 'vistaGrupo', 'vistaManual'];
  let vistaActual = null;

  function ver(nombre) {
    VISTAS.forEach((v) => ($(v).hidden = v !== nombre));
    if (vistaActual !== nombre) window.scrollTo(0, 0);
    vistaActual = nombre;
  }

  // ===== Fechas =====
  const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const dos = (n) => String(n).padStart(2, '0');
  const aISO = (d) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  const hoyISO = () => aISO(new Date());

  function deISO(iso) {
    const [a, m, d] = iso.split('-').map(Number);
    return new Date(a, m - 1, d);
  }

  function sumarDias(iso, n) {
    const d = deISO(iso);
    d.setDate(d.getDate() + n);
    return aISO(d);
  }

  function fechaLarga(iso, hora) {
    const f = deISO(iso);
    const [hh, mm] = hora.split(':');
    return `${DIAS[f.getDay()]} ${f.getDate()}/${f.getMonth() + 1} · ${Number(hh)}${mm !== '00' ? ':' + mm : ''} hs`;
  }

  // ===== Grupos guardados en este celu =====
  const entrada = (codigo) => estado.grupos.find((g) => g.codigo === codigo);
  const linkDe = (codigo) => `${location.origin}${location.pathname}#g=${encodeURIComponent(codigo)}`;

  // Grupo abierto ahora (con sus suscripciones a la base de datos).
  let actual = null;

  const jugadorDe = (id) => actual && actual.datos && actual.datos.jugadores.find((j) => j.id === id);
  const nombreDe = (id) => (jugadorDe(id) ? jugadorDe(id).nombre : '(ya no está)');
  const yoId = () => (actual ? (entrada(actual.codigo) || {}).yo : null);

  function cerrarActual() {
    if (!actual) return;
    actual.apagar.forEach((f) => f());
    if (actual.apagarAsistencia) actual.apagarAsistencia();
    actual = null;
  }

  let ultimoError = 0;
  function errorConexion() {
    if (Date.now() - ultimoError < 8000) return;
    ultimoError = Date.now();
    Tatan.toast('No se pudo conectar con la base de datos. Revisá la conexión.');
  }

  function errorEscritura(e) {
    Tatan.toast('No se pudo guardar el cambio' + (e && e.code === 'permission-denied' ? ' (no permitido)' : '') + '.');
  }

  // Lo que llega de la base de datos lo puede haber escrito cualquiera con el código:
  // se valida antes de usarlo.
  const ID_VALIDO = /^[a-z0-9]{6,32}$/;

  function limpiarDatos(datos) {
    if (!datos || typeof datos !== 'object') return null;
    const jugadores = (Array.isArray(datos.jugadores) ? datos.jugadores : [])
      .filter((j) => j && typeof j.id === 'string' && ID_VALIDO.test(j.id) && typeof j.nombre === 'string' && j.nombre.trim())
      .slice(0, 60)
      .map((j) => ({ id: j.id, nombre: j.nombre.trim().slice(0, 24), nivel: Math.min(5, Math.max(1, Math.round(Number(j.nivel)) || 3)) }));
    return { nombre: String(datos.nombre || 'Grupo').slice(0, 40), jugadores };
  }

  // ===== Abrir un grupo =====
  async function abrirGrupo(codigo) {
    cerrarActual();
    estado.grupoActivo = codigo;
    estado.manual = false;
    D.guardar();

    const { gid, clave } = await TatanDB.codigoAClave(codigo);
    const a = (actual = {
      codigo, gid, clave,
      datos: null,
      partidos: null,
      asistencia: {},
      asistenciaLista: false,
      pid: null,
      pidSuscripto: undefined,
      apagar: [],
      apagarAsistencia: null,
      recientes: new Set(),
      ultimoGuardado: null,
      cancelados: new Set(),
      ui: {},
    });
    ver('vistaGrupo');
    $('vistaGrupo').innerHTML = '<section class="panel"><p class="ayuda">Cargando el grupo…</p></section>';

    a.apagar.push(
      TatanDB.escucharGrupo(
        gid,
        clave,
        (datos, info) => {
          if (actual !== a) return;
          datos = limpiarDatos(datos);
          if (!datos) return grupoNoEncontrado(a, info && info.desdeCache);
          const antes = a.datos;
          a.datos = datos;
          const e = entrada(codigo);
          if (e && e.nombre !== datos.nombre) {
            e.nombre = datos.nombre;
            D.guardar();
          }
          if (antes && JSON.stringify(datos) !== a.ultimoGuardado && JSON.stringify(datos) !== JSON.stringify(antes)) {
            Tatan.toast('Se actualizó la lista del grupo');
          }
          decidirVista();
        },
        errorConexion
      )
    );

    a.apagar.push(
      TatanDB.escucharPartidos(
        gid,
        (partidos) => {
          if (actual !== a) return;
          avisarCambiosDePartidos(a, a.partidos, partidos);
          a.partidos = partidos;
          const proximos = partidosProximos();
          if (!a.pid || !proximos.some((p) => p.id === a.pid)) a.pid = proximos[0] ? proximos[0].id : null;
          suscribirAsistencia(a);
          render();
        },
        errorConexion
      )
    );
  }

  function grupoNoEncontrado(a, desdeCache) {
    if (desdeCache) {
      $('vistaGrupo').innerHTML =
        '<section class="panel"><p>Este grupo todavía no se descargó en este celu y no hay conexión.</p><p class="ayuda">Volvé a abrirlo cuando tengas señal.</p></section>';
      return;
    }
    const e = entrada(a.codigo);
    cerrarActual();
    estado.grupos = estado.grupos.filter((g) => g.codigo !== a.codigo);
    estado.grupoActivo = null;
    D.guardar();
    mostrarInicio(`No encontramos el grupo${e ? ' «' + e.nombre + '»' : ''}. Pedile el link nuevo a quien organiza.`);
  }

  function decidirVista() {
    if (!actual || !actual.datos) return;
    const yo = yoId();
    if (!yo || !jugadorDe(yo)) {
      mostrarQuien();
      return;
    }
    ver('vistaGrupo');
    render();
  }

  // ===== Partidos y asistencia =====
  function partidosProximos() {
    const hoy = hoyISO();
    return (actual.partidos || []).filter((p) => p.fecha >= hoy).sort((x, y) => (x.fecha + x.hora).localeCompare(y.fecha + y.hora));
  }

  const partidoActual = () => (actual && actual.partidos ? actual.partidos.find((p) => p.id === actual.pid) : null);

  function suscribirAsistencia(a) {
    if (a.pidSuscripto === a.pid) return;
    if (a.apagarAsistencia) a.apagarAsistencia();
    a.apagarAsistencia = null;
    a.asistencia = {};
    a.asistenciaLista = false;
    a.pidSuscripto = a.pid;
    if (!a.pid) return;
    const pid = a.pid;
    a.apagarAsistencia = TatanDB.escucharAsistencia(
      a.gid,
      pid,
      (asistencia) => {
        if (actual !== a || a.pid !== pid) return;
        if (a.asistenciaLista) avisarCambiosDeAsistencia(a, a.asistencia, asistencia);
        a.asistencia = asistencia;
        a.asistenciaLista = true;
        render();
      },
      errorConexion
    );
  }

  const textoVoy = (v) => (v === true ? 'va' : v === false ? 'no va' : 'sin responder');

  function avisarCambiosDeAsistencia(a, antes, ahora) {
    const ids = new Set([...Object.keys(antes), ...Object.keys(ahora)]);
    const cambios = [];
    ids.forEach((id) => {
      const v0 = antes[id] ? antes[id].voy : null;
      const v1 = ahora[id] ? ahora[id].voy : null;
      if (v0 === v1) return;
      const clave = `${id}:${v1}`;
      if (a.recientes.has(clave)) {
        a.recientes.delete(clave); // lo marcó este celu
        return;
      }
      cambios.push({ id, voy: v1, por: ahora[id] ? ahora[id].por : null });
    });
    if (!cambios.length || cambios.length > 3) return;
    const c = cambios[cambios.length - 1];
    if (c.por && c.por !== c.id) Tatan.toast(`${nombreDe(c.por)} marcó a ${nombreDe(c.id)}: ${textoVoy(c.voy)}`);
    else if (c.voy === true) Tatan.toast(`${nombreDe(c.id)} confirmó que va ✅`);
    else if (c.voy === false) Tatan.toast(`${nombreDe(c.id)} avisó que no va`);
  }

  const firmaEquipos = (e) => (e ? e.a.join() + '|' + e.b.join() : '');

  function avisarCambiosDePartidos(a, antes, ahora) {
    if (!antes) return;
    const yo = yoId();
    ahora.forEach((p) => {
      const viejo = antes.find((x) => x.id === p.id);
      if (!viejo) {
        if (p.creadoPor !== yo) Tatan.toast(`${nombreDe(p.creadoPor)} creó el partido del ${fechaLarga(p.fecha, p.hora)}`);
      } else if (p.equipos && firmaEquipos(p.equipos) !== firmaEquipos(viejo.equipos) && p.equipos.armadoPor !== yo) {
        Tatan.toast(`${nombreDe(p.equipos.armadoPor)} armó los equipos`);
      }
    });
    antes.forEach((p) => {
      if (!ahora.some((x) => x.id === p.id) && !a.cancelados.has(p.id)) Tatan.toast('Se borró un partido');
    });
  }

  // ===== Render de la vista del grupo =====
  function render() {
    if (!actual || !actual.datos || vistaActual !== 'vistaGrupo') return;
    const cont = $('vistaGrupo');
    const valores = {};
    cont.querySelectorAll('[data-campo]').forEach((el) => (valores[el.dataset.campo] = el.value));
    const activo = document.activeElement && cont.contains(document.activeElement) ? document.activeElement.dataset.campo : null;

    cont.innerHTML = panelSelector() + panelPartido() + panelEquipos() + panelLista();

    cont.querySelectorAll('[data-campo]').forEach((el) => {
      if (valores[el.dataset.campo] !== undefined) el.value = valores[el.dataset.campo];
    });
    if (activo) {
      const el = cont.querySelector(`[data-campo="${activo}"]`);
      if (el) el.focus();
    }
  }

  function panelSelector() {
    const a = actual;
    const otros = estado.grupos.filter((g) => g.codigo !== a.codigo);
    const menu = a.ui.menu
      ? `<div class="menu-grupos">
          ${otros.map((g) => `<button type="button" class="opcion-menu" data-accion="cambiar-grupo" data-codigo="${esc(g.codigo)}">👥 ${esc(g.nombre)}</button>`).join('')}
          <button type="button" class="opcion-menu" data-accion="compartir-grupo">📤 Compartir link del grupo</button>
          <button type="button" class="opcion-menu" data-accion="unirme-otro">Unirme a otro grupo</button>
          <button type="button" class="opcion-menu" data-accion="crear-otro">Crear otro grupo</button>
          <button type="button" class="opcion-menu" data-accion="usar-manual">Usar sin grupo (lista a mano)</button>
          <button type="button" class="opcion-menu peligro" data-accion="salir-grupo">Salir de este grupo</button>
        </div>`
      : '';
    return `<section class="panel selector">
        <div class="fila">
          <button type="button" class="selector-boton" data-accion="menu" aria-expanded="${Boolean(a.ui.menu)}">👥 <strong>${esc(a.datos.nombre)}</strong> ▾</button>
          <span class="ayuda">Sos <strong>${esc(nombreDe(yoId()))}</strong> · <button type="button" class="btn-link" data-accion="cambiar-yo">No soy yo</button></span>
        </div>
        ${menu}
      </section>`;
  }

  function sugerenciaPartido() {
    const hoy = hoyISO();
    const ordenados = (actual.partidos || []).slice().sort((x, y) => y.fecha.localeCompare(x.fecha));
    const ultimo = ordenados[0];
    if (!ultimo) return { fecha: hoy, hora: '21:00', cancha: '5' };
    let fecha = ultimo.fecha;
    do fecha = sumarDias(fecha, 7);
    while (fecha < hoy);
    return { fecha, hora: ultimo.hora, cancha: ultimo.cancha };
  }

  function panelSinPartido() {
    const a = actual;
    if (!a.ui.formPartido) {
      return `<section class="panel">
          <h2>Próximo partido</h2>
          <p class="ayuda">No hay ningún partido creado.</p>
          <button type="button" class="btn btn-ancho" data-accion="abrir-form-partido">+ Nuevo partido</button>
        </section>`;
    }
    const s = sugerenciaPartido();
    return `<section class="panel">
        <h2>Nuevo partido</h2>
        <form class="form-partido" data-form="partido">
          <label class="etiqueta">Fecha<input class="campo" type="date" data-campo="fecha" value="${s.fecha}" min="${hoyISO()}" required></label>
          <label class="etiqueta">Hora<input class="campo" type="time" data-campo="hora" value="${s.hora}" required></label>
          <label class="etiqueta ancho">Cancha
            <select class="campo" data-campo="cancha">
              <option value="5" ${s.cancha === '5' ? 'selected' : ''}>Cancha de 5 (10 jugadores)</option>
              <option value="7" ${s.cancha === '7' ? 'selected' : ''}>Cancha de 7 (14 jugadores)</option>
            </select>
          </label>
          <button type="button" class="btn btn-secundario" data-accion="cerrar-form-partido">Cancelar</button>
          <button type="submit" class="btn">Crear</button>
        </form>
      </section>`;
  }

  function chips(lista, clase) {
    if (!lista.length) return '<span class="ayuda">Nadie</span>';
    const yo = yoId();
    return lista
      .map(
        (j) =>
          `<button type="button" class="chip ${clase}${j.id === yo ? ' yo' : ''}" data-accion="ciclar" data-id="${esc(j.id)}" title="Tocá para cambiar a ${esc(j.nombre)}">${esc(j.nombre)}</button>`
      )
      .join('');
  }

  function panelPartido() {
    const a = actual;
    if (a.partidos === null) return '<section class="panel"><p class="ayuda">Cargando partidos…</p></section>';
    const p = partidoActual();
    if (!p) return panelSinPartido();

    const cupo = D.CUPO[p.cancha];
    const voyDe = (id) => (a.asistencia[id] ? a.asistencia[id].voy : null);
    const jugadores = a.datos.jugadores;
    const van = jugadores.filter((j) => voyDe(j.id) === true);
    const noVan = jugadores.filter((j) => voyDe(j.id) === false);
    const pend = jugadores.filter((j) => voyDe(j.id) === null);
    const mio = voyDe(yoId());
    const lleno = van.length >= cupo;
    const pct = Math.min(100, (van.length / cupo) * 100);
    const otros = partidosProximos().filter((x) => x.id !== p.id);

    const borrar = a.ui.confirmarBorrar
      ? `<div class="fila"><span class="ayuda">¿Borrar el partido para todos?</span><span class="botones-chicos"><button type="button" class="btn btn-chico btn-secundario" data-accion="cancelar-borrar">No</button><button type="button" class="btn btn-chico" data-accion="borrar-partido">Sí, borrar</button></span></div>`
      : `<div class="fila"><button type="button" class="btn-link" data-accion="avisar-grupo">📤 Avisar al grupo</button><button type="button" class="btn-link" data-accion="abrir-form-partido-otro">+ Otro partido</button><button type="button" class="btn-link" data-accion="pedir-borrar">Borrar partido</button></div>`;

    return `<section class="panel partido">
        <div>
          <p class="partido-titulo">⚽ ${fechaLarga(p.fecha, p.hora)}</p>
          <p class="ayuda">Cancha de ${p.cancha} · lo creó ${esc(nombreDe(p.creadoPor))}</p>
        </div>
        ${otros.length ? `<div class="chips">${otros.map((o) => `<button type="button" class="chip pend" data-accion="elegir-partido" data-pid="${esc(o.id)}">También: ${fechaLarga(o.fecha, o.hora)}</button>`).join('')}</div>` : ''}
        <p class="pregunta">¿Vas, ${esc(nombreDe(yoId()))}?</p>
        <div class="respuestas">
          <button type="button" class="btn resp ${mio === true ? 'elegido-voy' : ''}" data-accion="voy" aria-pressed="${mio === true}">✅ Voy</button>
          <button type="button" class="btn resp ${mio === false ? 'elegido-no' : ''}" data-accion="novoy" aria-pressed="${mio === false}">No voy</button>
        </div>
        <div class="cupo">
          <div class="cupo-texto"><span>Confirmados</span><span>${van.length} / ${cupo}${lleno ? ' ✔' : ''}</span></div>
          <div class="barra-cupo ${lleno ? 'lleno' : ''}"><span style="width:${pct}%"></span></div>
        </div>
        <div class="grupo-chips"><h3>Van (${van.length})</h3><div class="chips">${chips(van, 'va')}</div></div>
        <div class="grupo-chips"><h3>No van (${noVan.length})</h3><div class="chips">${chips(noVan, 'no')}</div></div>
        <div class="grupo-chips"><h3>Sin responder (${pend.length})</h3><div class="chips">${chips(pend, 'pend')}</div></div>
        <p class="ayuda">Tocá un nombre para marcar por otro (por si avisó por WhatsApp).</p>
        <button type="button" class="btn btn-ancho ${lleno ? 'btn-destacado' : ''}" data-accion="armar" ${van.length < 2 ? 'disabled' : ''}>⚖️ ${p.equipos ? 'Volver a armar equipos' : 'Armar equipos'}</button>
        ${borrar}
      </section>
      ${a.ui.formPartidoOtro ? panelFormOtro() : ''}`;
  }

  function panelFormOtro() {
    actual.ui.formPartido = true;
    const html = panelSinPartido();
    actual.ui.formPartido = false;
    return html;
  }

  function firmaConfirmados() {
    const a = actual;
    return a.datos.jugadores
      .filter((j) => a.asistencia[j.id] && a.asistencia[j.id].voy === true)
      .map((j) => j.id)
      .sort()
      .join(',');
  }

  function panelEquipos() {
    const p = partidoActual();
    if (!p || !p.equipos) return '';
    const e = p.equipos;
    const lista = (ids) => ids.map((id) => `<li>${esc(nombreDe(id))}</li>`).join('');
    const hora = e.armadoEn && e.armadoEn.toDate ? e.armadoEn.toDate() : new Date();
    const cambio = actual.asistenciaLista && e.firma !== firmaConfirmados();
    return `<section class="panel resultado">
        <div class="fila"><h2>Equipos</h2><span class="ayuda">Armados por ${esc(nombreDe(e.armadoPor))} · ${dos(hora.getHours())}:${dos(hora.getMinutes())}</span></div>
        ${cambio ? '<p class="aviso">Cambió la lista de confirmados desde que se armaron. Volvé a armar.</p>' : ''}
        <div class="equipos">
          <div class="equipo equipo-a"><h2>Equipo 1 <span class="cantidad">(${e.a.length})</span></h2><ul>${lista(e.a)}</ul></div>
          <div class="equipo equipo-b"><h2>Equipo 2 <span class="cantidad">(${e.b.length})</span></h2><ul>${lista(e.b)}</ul></div>
        </div>
        <p class="diferencia">${e.diferencia === 0 ? 'Parejos: misma suma de nivel.' : `Diferencia de nivel: ${e.diferencia}.`} Todos ven estos mismos equipos.</p>
        <div class="acciones">
          <button type="button" class="btn btn-secundario" data-accion="compartir-equipos">📤 Compartir</button>
          <button type="button" class="btn" data-accion="ver-cancha">📋 Ver en la cancha</button>
        </div>
      </section>`;
  }

  function panelLista() {
    const a = actual;
    if (!a.ui.lista) {
      return `<button type="button" class="btn btn-secundario btn-ancho" data-accion="toggle-lista">✏️ Editar lista y niveles (${a.datos.jugadores.length})</button>`;
    }
    const filas = a.datos.jugadores
      .map((j) => {
        const opciones = [1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === j.nivel ? 'selected' : ''}>${n} ★</option>`).join('');
        return `<li class="jugador">
            <input class="campo nombre" data-cambio="nombre" data-campo="nombre-${esc(j.id)}" data-id="${esc(j.id)}" value="${esc(j.nombre)}" maxlength="24" aria-label="Nombre">
            <select class="campo nivel" data-cambio="nivel" data-id="${esc(j.id)}" aria-label="Nivel de ${esc(j.nombre)}">${opciones}</select>
            <button type="button" class="quitar" data-accion="quitar" data-id="${esc(j.id)}" aria-label="Quitar a ${esc(j.nombre)}">✕</button>
          </li>`;
      })
      .join('');
    return `<section class="panel">
        <div class="fila"><h2>Lista y niveles</h2><button type="button" class="btn-link" data-accion="toggle-lista">Cerrar</button></div>
        <label class="etiqueta">Nombre del grupo
          <input class="campo" data-cambio="nombre-grupo" data-campo="nombre-grupo" value="${esc(a.datos.nombre)}" maxlength="40">
        </label>
        <p class="ayuda">Nivel: 1 = flojo · 5 = crack. Cualquiera con el código puede editar esto y les llega a todos.</p>
        <ul class="lista-jugadores">${filas}</ul>
        <form class="fila-agregar" data-form="agregar-jugador">
          <input class="campo" data-campo="nuevo-jugador" placeholder="Agregar jugador" maxlength="24" autocomplete="off" aria-label="Nombre del jugador nuevo">
          <button type="submit" class="btn">Agregar</button>
        </form>
      </section>`;
  }

  // ===== Escrituras =====
  function guardarLista(mutar) {
    const a = actual;
    const nuevo = JSON.parse(JSON.stringify(a.datos));
    mutar(nuevo);
    a.ultimoGuardado = JSON.stringify(nuevo);
    a.datos = nuevo;
    render();
    TatanDB.guardarGrupo(a.gid, a.clave, nuevo).catch(errorEscritura);
  }

  function marcar(id, voy) {
    const a = actual;
    const p = partidoActual();
    if (!p) return;
    // Firestore avisa el cambio local al instante (aun sin señal); esto evita el aviso de "llegó un cambio".
    a.recientes.add(`${id}:${voy}`);
    TatanDB.marcar(a.gid, p.id, id, voy, yoId()).catch(errorEscritura);
  }

  function textoEquipos(p) {
    const e = p.equipos;
    const lineas = [`⚽ ${actual.datos.nombre} · ${fechaLarga(p.fecha, p.hora)} (cancha de ${p.cancha})`, '', '⚪ Equipo 1'];
    e.a.forEach((id) => lineas.push('• ' + nombreDe(id)));
    lineas.push('', '🟡 Equipo 2');
    e.b.forEach((id) => lineas.push('• ' + nombreDe(id)));
    return lineas.join('\n');
  }

  // ===== Acciones de la vista del grupo =====
  function accion(nombre, el) {
    const a = actual;
    if (!a || !a.datos) return;
    const p = partidoActual();
    switch (nombre) {
      case 'menu':
        a.ui.menu = !a.ui.menu;
        render();
        break;
      case 'cambiar-grupo':
        abrirGrupo(el.dataset.codigo);
        break;
      case 'compartir-grupo':
        a.ui.menu = false;
        render();
        compartirGrupo(a.codigo, a.datos.nombre);
        break;
      case 'unirme-otro':
        cerrarActual();
        mostrarInicio();
        break;
      case 'crear-otro':
        cerrarActual();
        abrirCrear();
        break;
      case 'usar-manual':
        usarManual();
        break;
      case 'salir-grupo': {
        const e = entrada(a.codigo);
        cerrarActual();
        estado.grupos = estado.grupos.filter((g) => g !== e);
        estado.grupoActivo = null;
        D.guardar();
        if (estado.grupos.length) abrirGrupo(estado.grupos[0].codigo);
        else mostrarInicio();
        Tatan.toast(`Saliste de ${e.nombre}`, {
          accion: 'Deshacer',
          alHacer: () => {
            estado.grupos.push(e);
            D.guardar();
            abrirGrupo(e.codigo);
          },
        });
        break;
      }
      case 'cambiar-yo':
        mostrarQuien();
        break;
      case 'abrir-form-partido':
        a.ui.formPartido = true;
        render();
        break;
      case 'abrir-form-partido-otro':
        a.ui.formPartidoOtro = true;
        render();
        break;
      case 'cerrar-form-partido':
        a.ui.formPartido = false;
        a.ui.formPartidoOtro = false;
        render();
        break;
      case 'elegir-partido':
        a.pid = el.dataset.pid;
        suscribirAsistencia(a);
        render();
        break;
      case 'voy':
      case 'novoy': {
        const voy = nombre === 'voy';
        if (a.asistencia[yoId()] && a.asistencia[yoId()].voy === voy) return;
        marcar(yoId(), voy);
        break;
      }
      case 'ciclar': {
        const id = el.dataset.id;
        const v = a.asistencia[id] ? a.asistencia[id].voy : null;
        marcar(id, v === true ? false : v === false ? null : true);
        break;
      }
      case 'armar': {
        if (!p) return;
        const confirmados = a.datos.jugadores.filter((j) => a.asistencia[j.id] && a.asistencia[j.id].voy === true);
        if (confirmados.length < 2) return;
        const r = D.armarEquipos(confirmados.map((j) => ({ id: j.id, nombre: j.nombre, nivel: j.nivel })), true);
        const equipos = {
          a: r.a.map((j) => j.id),
          b: r.b.map((j) => j.id),
          diferencia: r.diferencia,
          armadoPor: yoId(),
          firma: firmaConfirmados(),
        };
        p.equipos = { ...equipos, armadoEn: null };
        render();
        TatanDB.guardarEquipos(a.gid, p.id, equipos).catch(errorEscritura);
        break;
      }
      case 'compartir-equipos':
        if (p && p.equipos) Tatan.compartirTexto(textoEquipos(p));
        break;
      case 'avisar-grupo':
        if (p) {
          Tatan.compartirTexto(
            `⚽ ${a.datos.nombre}: ${fechaLarga(p.fecha, p.hora)} (cancha de ${p.cancha}).\nConfirmá si vas acá: ${linkDe(a.codigo)}`
          );
        }
        break;
      case 'ver-cancha':
        if (p && p.equipos) {
          Tatan.guardar('equipos', {
            cancha: p.cancha,
            a: p.equipos.a.map(nombreDe),
            b: p.equipos.b.map(nombreDe),
            diferencia: p.equipos.diferencia,
            equilibrado: true,
          });
          location.href = '../Plantilla/Plantilla.html?importar=1';
        }
        break;
      case 'pedir-borrar':
        a.ui.confirmarBorrar = true;
        render();
        break;
      case 'cancelar-borrar':
        a.ui.confirmarBorrar = false;
        render();
        break;
      case 'borrar-partido':
        a.ui.confirmarBorrar = false;
        if (!p) return;
        a.cancelados.add(p.id);
        a.partidos = a.partidos.filter((x) => x.id !== p.id);
        a.pid = partidosProximos()[0] ? partidosProximos()[0].id : null;
        suscribirAsistencia(a);
        render();
        TatanDB.cancelarPartido(a.gid, p.id).catch(errorEscritura);
        break;
      case 'toggle-lista':
        a.ui.lista = !a.ui.lista;
        render();
        break;
      case 'quitar': {
        const id = el.dataset.id;
        const j = jugadorDe(id);
        if (!j) return;
        const posicion = a.datos.jugadores.indexOf(j);
        guardarLista((d) => (d.jugadores = d.jugadores.filter((x) => x.id !== id)));
        Tatan.toast(`Se quitó a ${j.nombre}`, {
          accion: 'Deshacer',
          alHacer: () => guardarLista((d) => d.jugadores.splice(posicion, 0, j)),
        });
        break;
      }
    }
  }

  $('vistaGrupo').addEventListener('click', (e) => {
    const el = e.target.closest('[data-accion]');
    if (el) accion(el.dataset.accion, el);
  });

  $('vistaGrupo').addEventListener('submit', (e) => {
    const form = e.target.closest('[data-form]');
    if (!form || !actual) return;
    e.preventDefault();
    const campo = (n) => form.querySelector(`[data-campo="${n}"]`);
    if (form.dataset.form === 'partido') {
      const datos = {
        fecha: campo('fecha').value,
        hora: campo('hora').value,
        cancha: campo('cancha').value,
        creadoPor: yoId(),
      };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha) || !/^\d{2}:\d{2}$/.test(datos.hora)) {
        Tatan.toast('Completá la fecha y la hora');
        return;
      }
      actual.ui.formPartido = false;
      actual.ui.formPartidoOtro = false;
      const a = actual;
      TatanDB.crearPartido(a.gid, { ...datos, alFallar: errorEscritura }).then((pid) => {
        if (actual !== a) return;
        a.pid = pid;
        suscribirAsistencia(a);
        render();
      }, errorEscritura);
    } else if (form.dataset.form === 'agregar-jugador') {
      const nombre = campo('nuevo-jugador').value.trim().slice(0, 24);
      if (!nombre) return;
      campo('nuevo-jugador').value = '';
      guardarLista((d) => d.jugadores.push({ id: Tatan.id(), nombre, nivel: 3 }));
    }
  });

  $('vistaGrupo').addEventListener('change', (e) => {
    const el = e.target.closest('[data-cambio]');
    if (!el || !actual) return;
    if (el.dataset.cambio === 'nivel') {
      const n = Number(el.value);
      guardarLista((d) => {
        const j = d.jugadores.find((x) => x.id === el.dataset.id);
        if (j) j.nivel = n;
      });
    } else if (el.dataset.cambio === 'nombre') {
      const nuevo = el.value.trim().slice(0, 24);
      const j = jugadorDe(el.dataset.id);
      if (!j || !nuevo || nuevo === j.nombre) {
        if (j) el.value = j.nombre;
        return;
      }
      guardarLista((d) => {
        const x = d.jugadores.find((y) => y.id === el.dataset.id);
        if (x) x.nombre = nuevo;
      });
    } else if (el.dataset.cambio === 'nombre-grupo') {
      const nuevo = el.value.trim().slice(0, 40);
      if (!nuevo || nuevo === actual.datos.nombre) {
        el.value = actual.datos.nombre;
        return;
      }
      guardarLista((d) => (d.nombre = nuevo));
    }
  });

  // ===== ¿Quién sos? =====
  function mostrarQuien() {
    const a = actual;
    if (!a || !a.datos) return;
    $('quienGrupo').textContent = `👥 ${a.datos.nombre}`;
    $('quienChips').innerHTML = a.datos.jugadores
      .map((j) => `<button type="button" class="chip grande" data-id="${esc(j.id)}">${esc(j.nombre)}</button>`)
      .join('');
    ver('vistaQuien');
  }

  function elegirYo(id) {
    const e = entrada(actual.codigo);
    if (!e) return;
    e.yo = id;
    D.guardar();
    ver('vistaGrupo');
    render();
  }

  $('quienChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]');
    if (b && actual) elegirYo(b.dataset.id);
  });

  $('formMeAgrego').addEventListener('submit', (e) => {
    e.preventDefault();
    const nombre = $('meAgrego').value.trim().slice(0, 24);
    if (!nombre || !actual || !actual.datos) return;
    $('meAgrego').value = '';
    const id = Tatan.id();
    guardarLista((d) => d.jugadores.push({ id, nombre, nivel: 3 }));
    elegirYo(id);
  });

  // ===== Inicio: unirse =====
  function mostrarInicio(aviso) {
    $('avisoInicio').hidden = !aviso;
    $('avisoInicio').textContent = aviso || '';
    ver('vistaInicio');
  }

  async function unirse(codigoCrudo) {
    const codigo = Tatan.normalizar(codigoCrudo);
    if (!codigo) return;
    if (entrada(codigo)) {
      abrirGrupo(codigo);
      return;
    }
    const boton = $('formUnirse').querySelector('button');
    boton.disabled = true;
    boton.textContent = 'Buscando…';
    let r;
    try {
      r = await TatanDB.buscarGrupo(codigo);
    } catch (e) {
      Tatan.toast('No se pudo conectar. Revisá la conexión y probá de nuevo.');
      return;
    } finally {
      boton.disabled = false;
      boton.textContent = 'Entrar';
    }
    if (!r) {
      Tatan.toast('No encontramos un grupo con ese código');
      $('codigoUnirse').select();
      return;
    }
    $('codigoUnirse').value = '';
    estado.grupos.push({ codigo, nombre: r.datos.nombre, yo: null });
    D.guardar();
    abrirGrupo(codigo);
  }

  $('formUnirse').addEventListener('submit', (e) => {
    e.preventDefault();
    unirse($('codigoUnirse').value);
  });

  // ===== Crear grupo =====
  function abrirCrear() {
    $('crearNombre').value = '';
    $('crearCodigo').value = TatanDB.generarCodigo();
    $('crearJugadores').value = '';
    ver('vistaCrear');
  }

  function parsearJugadores(texto) {
    const vistos = new Set();
    const jugadores = [];
    texto.split(/\r?\n|,/).forEach((linea) => {
      const nombre = linea.replace(/^[\s\-–•*·>\d.)]+/, '').trim().slice(0, 24);
      const clave = Tatan.normalizar(nombre);
      if (nombre && !vistos.has(clave)) {
        vistos.add(clave);
        jugadores.push({ id: Tatan.id(), nombre, nivel: 3 });
      }
    });
    return jugadores.slice(0, 40);
  }

  let creado = null;

  $('formCrear').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nombre = $('crearNombre').value.trim().slice(0, 40);
    const codigo = Tatan.normalizar($('crearCodigo').value);
    const jugadores = parsearJugadores($('crearJugadores').value);
    if (!nombre) return Tatan.toast('Poné un nombre para el grupo');
    if (codigo.length < 10) return Tatan.toast('El código tiene que tener al menos 10 caracteres');
    if (jugadores.length < 2) return Tatan.toast('Agregá al menos 2 jugadores, uno por renglón');

    const boton = $('formCrear').querySelector('button[type="submit"]');
    boton.disabled = true;
    boton.textContent = 'Creando…';
    try {
      await TatanDB.crearGrupo(codigo, { nombre, jugadores });
    } catch (err) {
      Tatan.toast(err.message === 'en-uso' ? 'Ese código ya está en uso. Probá otro (🎲).' : 'Para crear un grupo necesitás conexión.');
      return;
    } finally {
      boton.disabled = false;
      boton.textContent = 'Crear grupo';
    }
    estado.grupos.push({ codigo, nombre, yo: null });
    estado.grupoActivo = codigo;
    estado.manual = false;
    D.guardar();
    creado = { codigo, nombre };
    $('creadoCodigo').textContent = codigo;
    ver('vistaCreado');
  });

  $('btnOtroCodigo').addEventListener('click', () => ($('crearCodigo').value = TatanDB.generarCodigo()));
  $('btnIrCrear').addEventListener('click', abrirCrear);
  $('btnCancelarCrear').addEventListener('click', () => {
    if (estado.grupoActivo && entrada(estado.grupoActivo)) abrirGrupo(estado.grupoActivo);
    else mostrarInicio();
  });

  function compartirGrupo(codigo, nombre) {
    Tatan.compartirTexto(
      `Sumate a «${nombre}» en TatanTatan para confirmar los partidos y ver los equipos: ${linkDe(codigo)}\n(Código: ${codigo})`
    );
  }

  $('btnCompartirLink').addEventListener('click', () => creado && compartirGrupo(creado.codigo, creado.nombre));
  $('btnCopiarCodigo').addEventListener('click', async () => {
    if (!creado) return;
    try {
      await navigator.clipboard.writeText(creado.codigo);
      Tatan.toast('Código copiado');
    } catch (e) {
      Tatan.toast(`El código es: ${creado.codigo}`);
    }
  });
  $('btnSeguir').addEventListener('click', () => creado && abrirGrupo(creado.codigo));

  // ===== Sin grupo (lista a mano) =====
  function usarManual() {
    cerrarActual();
    estado.manual = true;
    D.guardar();
    ver('vistaManual');
  }

  $('btnIrManual').addEventListener('click', usarManual);
  $('btnSalirManual').addEventListener('click', () => {
    estado.manual = false;
    D.guardar();
    const codigo = estado.grupoActivo && entrada(estado.grupoActivo) ? estado.grupoActivo : estado.grupos[0] && estado.grupos[0].codigo;
    if (codigo) abrirGrupo(codigo);
    else mostrarInicio();
  });

  // ===== Conexión =====
  function actualizarConexion() {
    $('sinConexion').hidden = navigator.onLine || vistaActual === 'vistaManual';
  }
  window.addEventListener('online', actualizarConexion);
  window.addEventListener('offline', actualizarConexion);

  // ===== Link de invitación (#g=código) =====
  function codigoDelLink() {
    const m = location.hash.match(/^#g=(.+)$/);
    if (!m) return null;
    history.replaceState(null, '', location.pathname + location.search);
    try {
      return decodeURIComponent(m[1]);
    } catch (e) {
      return null;
    }
  }

  window.addEventListener('hashchange', () => {
    const codigo = codigoDelLink();
    if (codigo && TatanDB.disponible()) {
      mostrarInicio();
      $('codigoUnirse').value = codigo;
      unirse(codigo);
    }
  });

  // ===== Arranque =====
  function arrancar() {
    if (!TatanDB.disponible()) {
      $('barraManual').hidden = true; // sin base de datos: solo la lista a mano
      ver('vistaManual');
      return;
    }
    const codigo = codigoDelLink();
    if (codigo) {
      mostrarInicio();
      $('codigoUnirse').value = codigo;
      unirse(codigo);
    } else if (estado.manual) {
      ver('vistaManual');
    } else if (estado.grupoActivo && entrada(estado.grupoActivo)) {
      abrirGrupo(estado.grupoActivo);
    } else if (estado.grupos.length) {
      abrirGrupo(estado.grupos[0].codigo);
    } else {
      mostrarInicio();
    }
    actualizarConexion();
  }

  arrancar();
})();
