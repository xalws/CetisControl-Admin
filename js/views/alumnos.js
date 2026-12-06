/* Vista: Alumnos */
import { db } from "../firebase.js";
import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  query,
  orderBy,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, esc, norm, toast } from "../utils.js";
import { ESTATUS, ESTATUS_COLOR, TURNOS } from "../constants.js";
import { state, cache, listen, gruposUnicos, grupoIdDe, grupoCorto } from "../state.js";

// Solo Control Escolar agrega, edita o importa alumnos (Enfermería los consulta)
const puedeEditar = () => state.currentProfile?.rol === "control_escolar";
import { openModal, closeModal } from "../modal.js";
import { modalImportarAlumnos } from "./alumnosImportar.js";
import { crearCuentaAlumno, correoDeAlumno } from "../alumnoCuenta.js";
import { darDeBaja } from "../promocion.js";
import { generarCodigo, leerCodigo, guardarCodigo } from "../vinculo.js";
import { nuevaVigencia, pagoActivo, vigenciaVencida, fechaVigencia, textoFecha } from "../vigencia.js";

const DURACION_ESTATUS = 24 * 60 * 60 * 1000;
const INCIDENCIAS = { falta: "Falta", reporte: "Reporte", llamada_atencion: "Llamada de atención", castigo: "Castigo" };
let ultimoEstatus = new Map(); // matrícula -> etiqueta

function calcularEstatus() {
  const ms = (e) => e.fecha?.toMillis?.() ?? Date.now(); // fecha null = recién creado
  const mapa = new Map();
  [...cache.estatus]
    .filter((e) => INCIDENCIAS[e.tipo] && e._padre && Date.now() - ms(e) < DURACION_ESTATUS)
    .sort((a, b) => ms(a) - ms(b))
    .forEach((e) => mapa.set(e._padre, INCIDENCIAS[e.tipo])); // el más reciente queda al final
  ultimoEstatus = mapa;
}

const estatusDe = (a) => ultimoEstatus.get(a.id) || a.estatus || "Sin incidencias";
const opcionesEstatus = () => [...new Set([...ESTATUS, ...Object.values(INCIDENCIAS)])];

function filtrosHTML(f) {
  const grupos = gruposUnicos();
  return `
    <select data-f="grupo"><option value="">Grupo: Todos</option>${grupos.map((g) => `<option ${f.grupo === g ? "selected" : ""}>${esc(g)}</option>`).join("")}</select>
    <select data-f="turno"><option value="">Turno: Todos</option>${TURNOS.map((t) => `<option ${f.turno === t ? "selected" : ""}>${t}</option>`).join("")}</select>
    <select data-f="estado"><option value="">Estado: Todos</option><option value="Activo" ${f.estado === "Activo" ? "selected" : ""}>Activo</option><option value="Inactivo" ${f.estado === "Inactivo" ? "selected" : ""}>Inactivo (pago o vigencia)</option></select>
    <select data-f="estatus"><option value="">Estatus: Todos</option>${opcionesEstatus().map((s) => `<option ${f.estatus === s ? "selected" : ""}>${s}</option>`).join("")}</select>`;
}

function filtrarAlumnos(f) {
  const q = norm(f.q);
  return cache.alumnos.filter((a) => {
    const pagado = pagoActivo(a);
    return (
      (!q || norm(a.nombre).includes(q) || norm(a.matricula).includes(q)) &&
      (!f.grupo || a.grupo === f.grupo) &&
      (!f.turno || a.turno === f.turno) &&
      (!f.estado || (f.estado === "Activo") === pagado) &&
      (!f.estatus || estatusDe(a) === f.estatus)
    );
  });
}

function filaAlumnoHTML(a) {
  const pagado = pagoActivo(a);
  const estadoTxt = vigenciaVencida(a) ? "Vigencia vencida" : "Inactivo por pago";
  const est = estatusDe(a);
  const dentro = (a.ubicacion || "Fuera") === "Dentro";
  return `<tr>
    <td class="mono">${esc(a.matricula)}</td>
    <td class="name">${esc(a.nombre)}</td>
    <td>${esc(a.grupo)}</td><td>${esc(a.turno)}</td>
    <td><span class="pill ${pagado ? "green" : "red"}">${pagado ? "Activo" : estadoTxt}</span></td>
    <td><span class="pill ${ESTATUS_COLOR[est] || (est === "Sin incidencias" ? "green" : "red")}">${esc(est)}</span></td>
    <td class="${dentro ? "loc-dentro" : "loc-fuera"}">${dentro ? "Dentro" : "Fuera"}</td>
    ${puedeEditar() ? `<td class="acciones"><button class="btn btn-sm" data-edit="${esc(a.id)}">Editar</button></td>` : ""}
  </tr>`;
}

export function vistaAlumnos() {
  const f = { q: "", grupo: "", turno: "", estado: "", estatus: "" };

  if (!puedeEditar()) {
    $("#btn-add").hidden = true;
    $("#btn-import").hidden = true;
    $("thead tr th:last-child").remove();
  }

  const render = () => {
    calcularEstatus();
    $("#filters").innerHTML = filtrosHTML(f);
    document.querySelectorAll("#filters select").forEach(
      (s) =>
        (s.onchange = () => {
          f[s.dataset.f] = s.value;
          render();
        }),
    );

    const rows = filtrarAlumnos(f);
    $("#tbody").innerHTML = rows.length
      ? rows.map(filaAlumnoHTML).join("")
      : `<tr><td colspan="8" class="empty">Sin resultados</td></tr>`;
    $("#count").textContent = `Mostrando ${rows.length} alumnos`;

    document.querySelectorAll("#tbody [data-edit]").forEach((b) => {
      b.onclick = () => modalAlumno(cache.alumnos.find((x) => x.id === b.dataset.edit));
    });
  };

  // Los estatus vencen solos: se refresca la lista cada 5 minutos mientras esta pantalla esté abierta
  const reloj = setInterval(() => ($("#tbody") ? render() : clearInterval(reloj)), 5 * 60 * 1000);

  $("#q").oninput = (e) => {
    f.q = e.target.value;
    render();
  };
  if (puedeEditar()) {
    $("#btn-add").onclick = () => modalAlumno();
    $("#btn-import").onclick = () => modalImportarAlumnos();
  }
  listen("horarios", query(collection(db, "horarios")), () => {}); // para elegir el grupo donde recursa
  // Estatus puestos por profesores, enfermería o control escolar (todos los alumnos)
  listen("estatus", query(collectionGroup(db, "estatus")), render);
  listen(
    "alumnos",
    query(collection(db, "alumnos"), orderBy("nombre")),
    render,
  );
}

const CAMPOS_RECURSA = ["recursa", "grupoRecursa", "grupoRecursaId", "recursaTurno", "recursaEntrada", "recursaSalida", "recursaMateria", "recursaBloques", "recursaAvisoFecha"];

/* Grupos donde puede recursar: un grado menos y turno contrario al del alumno (horarios del ciclo actual) */
function gruposParaRecursar(grupo, turno) {
  const grado = parseInt(String(grupo).trim()[0], 10);
  if (!grado || grado < 2) return [];
  return cache.horarios.filter((h) => {
    const g = String(h.grupo || grupoCorto(h.id));
    return (!h.periodoId || h.periodoId === state.periodo) && h.turno && h.turno !== turno
      && parseInt(g[0], 10) === grado - 1;
  }).sort((x, y) => String(x.grupo).localeCompare(String(y.grupo)));
}

/* ---------- Agregar / editar alumno ---------- */
export function modalAlumno(a = null) {
  const edit = !!a;
  openModal(`
    <h3>${edit ? "Editar" : "Agregar"} alumno</h3>
    <p class="sub">${edit ? "La matrícula no se puede cambiar. Los cambios los ve también la app." : "Se crea su cuenta de la app: usuario y contraseña inicial = su matrícula (la cambia en su primer ingreso). Vigencia de 6 meses."}</p>
    ${edit && fechaVigencia(a) ? `<p class="sub">Vigencia hasta <b>${esc(textoFecha(fechaVigencia(a)))}</b>${vigenciaVencida(a) ? " (vencida)" : ""}. Se renueva al marcar el pago como activo en "Estado de pago".</p>` : ""}
    <form id="f-alumno">
      <div class="form-grid">
        <div class="field"><label>Matrícula *</label><input name="matricula" required value="${esc(a?.id)}" ${edit ? "readonly" : ""} /></div>
        <div class="field"><label>Grupo *</label><input name="grupo" required placeholder="102" value="${esc(a?.grupo)}" /></div>
        <div class="field full"><label>Nombre completo *</label><input name="nombre" required value="${esc(a?.nombre)}" /></div>
        <div class="field"><label>Turno *</label><select name="turno">${TURNOS.map((t) => `<option ${a?.turno === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
        <div class="field"><label>Correo institucional</label><input name="correo" type="email" value="${esc(a?.correo)}" placeholder="${edit ? "" : "Opcional (por defecto matrícula@cetis61.mx)"}" /></div>
      </div>
      ${edit ? `<div class="cred" style="margin-top:14px;display:flex;gap:12px;align-items:center">
        <div id="foto-box" style="width:72px;height:72px;border-radius:50%;background:#eee;overflow:hidden;flex:none"></div>
        <div><small>Foto de perfil (la toma el alumno en su primer ingreso)</small>
          <div id="foto-txt" class="hint">Cargando…</div>
          <button type="button" class="btn btn-sm" id="foto-quitar" hidden>Quitar foto (pedir otra)</button></div>
      </div>` : ""}
      <div class="field full" style="margin-top:12px">
        <label class="check"><input type="checkbox" name="recursa" id="f-recursa" ${a?.recursa ? "checked" : ""} /> Recursa materias (se le asigna un grupo de un grado menor en el turno contrario)</label>
      </div>
      <div class="field full" id="recursa-box" ${a?.recursa ? "" : "hidden"}>
        <label>Grupo donde recursa</label>
        <select name="recursa_grupo" id="f-recursa-grupo"></select>
        <label style="margin-top:8px">Materia que recursa</label>
        <select name="recursa_materia" id="f-recursa-materia"></select>
        <p class="hint" id="recursa-hint"></p>
      </div>
      ${edit ? `<div class="cred" style="margin-top:14px">
        <div><small>Código de vinculación (para el padre o tutor)</small><b class="mono" id="cod-val">Cargando…</b></div>
        <div style="display:flex;gap:8px;margin-top:6px">
          <button type="button" class="btn btn-sm" id="cod-copiar" hidden>Copiar</button>
          <button type="button" class="btn btn-sm" id="cod-gen" hidden>Generar</button>
        </div>
        <small class="hint">El padre lo escribe con la matrícula al crear su cuenta en la app. Regenerarlo invalida el anterior (los padres ya vinculados no se afectan).</small>
      </div>` : ""}
      <p class="error" id="f-err" hidden></p>
      <div class="modal-actions">
        ${edit ? `<button type="button" class="btn" id="f-baja" style="margin-right:auto">Dar de baja</button>` : ""}
        <button type="button" class="btn" data-close>Cancelar</button>
        <button class="btn btn-primary">Guardar</button>
      </div>
    </form>`);

  const mostrarError = (msg) => { $("#f-err").textContent = msg; $("#f-err").hidden = false; };
  if (edit) {
    getDoc(doc(db, "alumnos", a.id, "foto", "perfil")).then((s) => {
      if (s.exists() && s.data().b64) {
        $("#foto-box").innerHTML = `<img alt="" style="width:100%;height:100%;object-fit:cover" src="data:image/jpeg;base64,${s.data().b64}" />`;
        $("#foto-txt").textContent = "Foto registrada";
        $("#foto-quitar").hidden = false;
      } else $("#foto-txt").textContent = "Aún no se ha tomado la foto (la pedirá la app al entrar).";
    }).catch(() => ($("#foto-txt").textContent = "No se pudo leer la foto"));
    $("#foto-quitar").onclick = async () => {
      if (!confirm("¿Quitar la foto? La app le pedirá tomarse otra en su próximo ingreso.")) return;
      try { await deleteDoc(doc(db, "alumnos", a.id, "foto", "perfil")); } catch { return toast("No se pudo quitar la foto"); }
      $("#foto-box").innerHTML = ""; $("#foto-quitar").hidden = true; $("#foto-txt").textContent = "Foto quitada";
    };
    $("#f-baja").onclick = async () => {
      if (!confirm(`¿Dar de baja a ${a.nombre}? Se desactivará su cuenta y dejará de mostrarse en la plataforma.`)) return;
      try { await darDeBaja(a); } catch (ex) { console.error(ex); return mostrarError("No se pudo dar de baja (revisa permisos)"); }
      closeModal(); toast("Alumno dado de baja");
    };
  }
  // Grupo donde recursa: un grado menos, turno contrario. Sale del alumno que se está capturando.
  const pintarMaterias = () => {
    const h = cache.horarios.find((x) => x.id === $("#f-recursa-grupo").value);
    const mats = [...new Set((h?.bloques || []).map((b) => b.materia).filter(Boolean))].sort();
    $("#f-recursa-materia").innerHTML = mats.length
      ? mats.map((m) => `<option ${m === a?.recursaMateria ? "selected" : ""}>${esc(m)}</option>`).join("")
      : `<option value="">— El horario no tiene materias —</option>`;
  };
  $("#f-recursa-grupo").addEventListener("change", pintarMaterias);
  const pintarRecursa = () => {
    const sel = $("#f-recursa-grupo");
    const grupo = document.querySelector("#f-alumno [name=grupo]").value;
    const turno = document.querySelector("#f-alumno [name=turno]").value;
    const lista = gruposParaRecursar(grupo, turno);
    const actual = a?.grupoRecursa;
    sel.innerHTML = lista.length
      ? lista.map((h) => `<option value="${esc(h.id)}" ${(h.grupo || grupoCorto(h.id)) === actual ? "selected" : ""}>${esc(h.grupo || grupoCorto(h.id))} · ${esc(h.turno)} (${esc(h.entrada || "")}–${esc(h.salida || "")})</option>`).join("")
      : `<option value="">— Sin grupos disponibles —</option>`;
    sel.dispatchEvent(new Event("change"));
    pintarMaterias();
    $("#recursa-hint").textContent = lista.length
      ? "Solo asiste en el otro turno los días en que ese grupo tiene la materia. Si no llega 30 min después de iniciar la clase, se avisa por correo a su familia."
      : "No hay un horario de grado menor en el turno contrario. Créalo primero en Horarios.";
  };
  $("#f-recursa").onchange = (e) => { $("#recursa-box").hidden = !e.target.checked; if (e.target.checked) pintarRecursa(); };
  document.querySelectorAll("#f-alumno [name=grupo], #f-alumno [name=turno]").forEach((el) => el.addEventListener("change", pintarRecursa));
  if (a?.recursa) pintarRecursa();

  if (edit) {
    let codigo = null;
    const pintarCodigo = () => {
      $("#cod-val").textContent = codigo || "Sin código";
      $("#cod-copiar").hidden = !codigo;
      $("#cod-gen").hidden = false;
      $("#cod-gen").textContent = codigo ? "Regenerar" : "Generar";
    };
    leerCodigo(a.id)
      .then((c) => { codigo = c; pintarCodigo(); })
      .catch((ex) => { console.error(ex); $("#cod-val").textContent = "No se pudo leer (revisa permisos)"; });
    $("#cod-copiar").onclick = async () => {
      try { await navigator.clipboard.writeText(codigo); toast("Código copiado"); } catch { toast("No se pudo copiar"); }
    };
    $("#cod-gen").onclick = async () => {
      if (codigo && !confirm("¿Generar un código nuevo? El anterior dejará de servir para crear cuentas.")) return;
      const nuevo = generarCodigo();
      try { await guardarCodigo(a.id, nuevo); codigo = nuevo; pintarCodigo(); toast("Código generado"); }
      catch (ex) { console.error(ex); toast("No se pudo guardar el código (revisa permisos)"); }
    };
  }

  $("#f-alumno").onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    const id = d.matricula.trim();
    const grupo = d.grupo.trim();
    if (id.includes("/")) return mostrarError("La matrícula no puede contener '/'");
    if (grupo.includes("/")) return mostrarError("El grupo no puede contener '/'");

    // noControl y grupoId son los campos que usan la app y las reglas de Firestore
    const datos = {
      matricula: id,
      noControl: id,
      nombre: d.nombre.trim(),
      grupo,
      grupoId: grupoIdDe(grupo),
      turno: d.turno,
      correo: d.correo.trim(),
      actualizadoEn: serverTimestamp(),
    };

    if (d.recursa === "on") {
      const h = gruposParaRecursar(d.grupo, d.turno).find((x) => x.id === d.recursa_grupo);
      if (!h) return mostrarError("Elige el grupo donde recursa (un grado menos y turno contrario)");
      if (!d.recursa_materia) return mostrarError("Elige la materia que recursa");
      // Días y horas en que el grupo tiene esa materia: solo esos días asiste en ese turno
      const bloques = (h.bloques || []).filter((b) => b.materia === d.recursa_materia)
        .map((b) => ({ dia: b.dia, inicio: b.inicio, fin: b.fin }));
      Object.assign(datos, {
        recursa: true, grupoRecursa: h.grupo || grupoCorto(h.id), grupoRecursaId: h.id,
        recursaTurno: h.turno, recursaEntrada: h.entrada || "", recursaSalida: h.salida || "",
        recursaMateria: d.recursa_materia, recursaBloques: bloques,
      });
    } else if (edit) {
      CAMPOS_RECURSA.forEach((c) => (datos[c] = deleteField()));
    }

    const ref = doc(db, "alumnos", id);
    const btn = e.target.querySelector(".btn-primary");
    btn.disabled = true;
    let cuenta = null;
    let codigo = null;
    try {
      if (edit) {
        await updateDoc(ref, datos);
      } else {
        if ((await getDoc(ref)).exists()) { btn.disabled = false; return mostrarError("Ya existe un alumno con esa matrícula"); }

        // Cuenta de acceso: usuario = matrícula, contraseña inicial = matrícula
        cuenta = await crearCuentaAlumno({ matricula: id, nombre: datos.nombre, correo: datos.correo });
        if (!cuenta.ok && !cuenta.existe) { btn.disabled = false; return mostrarError(cuenta.error); }

        await setDoc(ref, {
          ...datos,
          correo: cuenta.correo,
          pagado: true,
          ...nuevaVigencia(), 
          estatus: "Sin incidencias",
          ubicacion: "Fuera",
          creado: serverTimestamp(),
        });
        // Código para que el padre cree su cuenta en la app
        codigo = generarCodigo();
        await guardarCodigo(id, codigo);
      }
    } catch (ex) {
      console.error(ex);
      btn.disabled = false;
      return mostrarError("No se pudo guardar (revisa permisos)");
    }

    if (!edit) return mostrarCredenciales(id, cuenta.correo, codigo, cuenta.ok ? "" : cuenta.error);
    closeModal();
    toast("Alumno actualizado");
  };
}

function mostrarCredenciales(matricula, correo, codigo, aviso = "") {
  openModal(`
    <div class="modal-ico">✓</div>
    <h3>Alumno agregado</h3>
    <p class="sub">${aviso ? esc(aviso) : "Su cuenta ya existe. En su primer ingreso a la app deberá cambiar la contraseña."}</p>
    <div class="cred">
      <div><small>Usuario</small><b>${esc(matricula)}</b>${correoDeAlumno(matricula) !== correo ? `<small>${esc(correo)}</small>` : ""}</div>
      ${aviso ? "" : `<div><small>Contraseña inicial</small><b class="mono">${esc(matricula)}</b></div>`}
      <div><small>Código de vinculación (para el padre o tutor)</small><b class="mono">${esc(codigo)}</b></div>
    </div>
    <div class="modal-actions"><button class="btn btn-primary" data-close>Listo</button></div>`, "small");
}