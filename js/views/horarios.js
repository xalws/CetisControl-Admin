import { db } from "../firebase.js";
import {
  collection, doc, setDoc, updateDoc, deleteDoc, query, orderBy, where, arrayUnion, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, esc, norm, toast } from "../utils.js";
import { TURNOS, MATERIAS } from "../constants.js";
import { state, cache, listen, grupoIdDe, grupoCorto } from "../state.js";
import { openModal, closeModal } from "../modal.js";

const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"];
const FILAS_NUEVAS = 7;

let grupoActual = "";

const buscarHorario = (grupo) => {
  const g = grupo.trim();
  return cache.horarios.find((h) => h.id === grupoIdDe(g))
    || cache.horarios.find((h) => norm(h.id) === norm(g));
};

const delCicloActual = (h) => !h.periodoId || h.periodoId === state.periodo;
const nombreGrupo = (h) => h.grupo || grupoCorto(h.id);

const profesores = () => cache.personal.filter((p) => p.rol === "profesor");

/* ---------- Calendario ---------- */
function franjas(bloques) {
  const mapa = new Map();
  bloques.forEach((b) => mapa.set(`${b.inicio}-${b.fin}`, { inicio: b.inicio, fin: b.fin }));
  return [...mapa.values()].sort((a, b) => a.inicio.localeCompare(b.inicio) || a.fin.localeCompare(b.fin));
}

function tablaHorarioHTML(bloques) {
  const filas = franjas(bloques).map((fr) => {
    const celdas = DIAS.map((_, i) => {
      const b = bloques.find((x) => x.dia === i + 1 && x.inicio === fr.inicio && x.fin === fr.fin);
      return b
        ? `<td class="celda">${esc(b.materia)}${b.profesorNombre ? `<small class="muted" style="display:block">${esc(b.profesorNombre)}</small>` : ""}</td>`
        : `<td class="celda vacia"></td>`;
    }).join("");
    return `<tr><th class="hora">${esc(fr.inicio)} – ${esc(fr.fin)}</th>${celdas}</tr>`;
  }).join("");

  return `<div class="table-card"><table class="hor-table">
    <thead><tr><th>Hora</th>${DIAS.map((d) => `<th>${d}</th>`).join("")}</tr></thead>
    <tbody>${filas}</tbody></table></div>`;
}

function renderResultado() {
  const cont = $("#horario-result");
  if (!cont) return;
  const grupos = $("#grupos-list");
  if (grupos) {
    grupos.innerHTML = cache.horarios
      .filter((h) => h.bloques?.length && delCicloActual(h))
      .map((h) => `<option value="${esc(nombreGrupo(h))}"></option>`).join("");
  }

  if (!grupoActual) {
    cont.innerHTML = `<div class="table-card"><p class="empty">Ingresa un grupo para ver su horario</p></div>`;
    return;
  }

  const h = buscarHorario(grupoActual);
  if (!h?.bloques?.length) {
    cont.innerHTML = `<div class="table-card"><p class="empty">No hay horario registrado para el grupo <b>${esc(grupoActual)}</b> en el ciclo ${esc(state.periodo)}.<br />
      <button class="btn btn-primary" id="btn-crear" style="margin-top:14px">Crear horario del grupo ${esc(grupoActual)}</button></p></div>`;
    $("#btn-crear").onclick = () => modalHorario({ grupo: grupoActual });
    return;
  }

  cont.innerHTML = `
    <div class="horario-head">
      <div><h2>Grupo ${esc(nombreGrupo(h))}</h2><span class="muted">${esc(h.turno || "")} · Ciclo ${esc(h.periodoId || state.periodo)}</span></div>
      <button class="btn" id="btn-editar">Editar horario</button>
    </div>
    ${tablaHorarioHTML(h.bloques)}`;
  $("#btn-editar").onclick = () => modalHorario(h);
}

export function vistaHorarios() {
  grupoActual = "";

  $("#form-buscar").onsubmit = (e) => {
    e.preventDefault();
    grupoActual = $("#grupo-q").value.trim();
    renderResultado();
  };
  $("#btn-add").onclick = () => modalHorario();

  renderResultado();
  listen("horarios", query(collection(db, "horarios"), orderBy("grupo")), renderResultado);
  // Profesores para elegirlos en cada clase
  listen("personal", query(collection(db, "usuarios"), where("rol", "==", "profesor")), () => {});
}

/* ---------- Editor del horario ---------- */
function selectMateriaHTML(dia, actual = "") {
  const opciones = actual && !MATERIAS.includes(actual) ? [...MATERIAS, actual] : MATERIAS;
  return `<select data-dia="${dia}">
    <option value="">— Libre —</option>
    ${opciones.map((m) => `<option ${m === actual ? "selected" : ""}>${esc(m)}</option>`).join("")}
  </select>`;
}

function opcionesProfesorHTML(materia, actual = { id: "", nombre: "" }, conservarHuerfano = true) {
  if (!materia) return `<option value="">—</option>`;
  const opt = (p) => `<option value="${esc(p.id)}" data-nombre="${esc(p.nombre)}" ${p.id === actual.id ? "selected" : ""}>${esc(p.nombre)}</option>`;
  const dan = profesores().filter((p) => (p.activo !== false || p.id === actual.id) && (p.materias || []).includes(materia));
  const huerfano = conservarHuerfano && actual.id && !dan.some((p) => p.id === actual.id)
    ? `<option value="${esc(actual.id)}" data-nombre="${esc(actual.nombre)}" selected>${esc(actual.nombre || "Profesor")} (ya no la imparte)</option>` : "";
  if (!dan.length && !huerfano) return `<option value="">Nadie imparte esta materia (agrégala en Personal)</option>`;
  return `<option value="">— Elige profesor —</option>${huerfano}${dan.map(opt).join("")}`;
}

function celdaEditHTML(dia, bloque = {}) {
  const materia = bloque.materia || "";
  return `<div class="celda-edit">
    ${selectMateriaHTML(dia, materia)}
    <div class="prof-wrap" style="margin-top:4px;${materia ? "" : "display:none"}">
      <select data-prof="${dia}">
        ${opcionesProfesorHTML(materia, { id: bloque.profesor || "", nombre: bloque.profesorNombre || "" })}
      </select>
    </div>
  </div>`;
}

function filaEditHTML(fr = { inicio: "", fin: "", bloques: [] }) {
  return `<tr>
    <td><div class="tiempo"><input type="time" name="inicio" value="${esc(fr.inicio)}" /><span>–</span><input type="time" name="fin" value="${esc(fr.fin)}" /></div></td>
    ${DIAS.map((_, i) => `<td>${celdaEditHTML(i, fr.bloques[i])}</td>`).join("")}
    <td><button type="button" class="linkish" data-del title="Quitar fila">✕</button></td>
  </tr>`;
}

function bloquesAFilas(bloques = []) {
  return franjas(bloques).map((fr) => {
    const delDia = DIAS.map((_, i) => bloques.find((b) => b.dia === i + 1 && b.inicio === fr.inicio && b.fin === fr.fin));
    return { ...fr, bloques: delDia };
  });
}

function leerBloques() {
  const bloques = [];
  for (const tr of document.querySelectorAll("#hor-body tr")) {
    const inicio = tr.querySelector("[name=inicio]").value;
    const fin = tr.querySelector("[name=fin]").value;
    const celdas = [...tr.querySelectorAll("[data-dia]")];
    if (!celdas.some((s) => s.value)) continue; 
    if (!inicio || !fin || inicio >= fin) throw new Error("Revisa las horas: cada fila con materias necesita inicio y fin válidos");
    celdas.forEach((sel, i) => {
      if (!sel.value) return;
      const prof = tr.querySelector(`[data-prof="${i}"]`);
      if (!prof?.value) throw new Error(`Elige el profesor de ${sel.value} (${DIAS[i]}, ${inicio})`);
      const nombre = prof.selectedOptions[0]?.dataset.nombre || prof.selectedOptions[0]?.textContent.trim() || "";
      bloques.push({ dia: i + 1, inicio, fin, materia: sel.value, profesor: prof.value, profesorNombre: nombre });
    });
  }
  if (!bloques.length) throw new Error("Agrega al menos una materia");
  return bloques;
}

function revisarEmpalmes(bloques, idPropio) {
  const choca = (a, b) => a.dia === b.dia && a.inicio < b.fin && b.inicio < a.fin;
  for (let i = 0; i < bloques.length; i++) {
    for (let j = i + 1; j < bloques.length; j++) {
      if (bloques[i].profesor === bloques[j].profesor && choca(bloques[i], bloques[j])) {
        throw new Error(`${bloques[i].profesorNombre} está en dos clases a la vez (${DIAS[bloques[i].dia - 1]} ${bloques[i].inicio})`);
      }
    }
  }
  for (const otro of cache.horarios) {
    if (otro.id === idPropio || !delCicloActual(otro)) continue;
    for (const b of bloques) {
      const c = (otro.bloques || []).find((x) => x.profesor === b.profesor && choca(x, b));
      if (c) throw new Error(`${b.profesorNombre} ya da clase en el grupo ${nombreGrupo(otro)} el ${DIAS[b.dia - 1]} de ${c.inicio} a ${c.fin}`);
    }
  }
}

export function modalHorario(h = {}) {
  if (h.grupo && !h.bloques) {
    const previo = buscarHorario(h.grupo);
    if (previo) h = { ...previo, ...h };
  }
  const esEdicion = !!h.bloques?.length;
  const filas = esEdicion ? bloquesAFilas(h.bloques) : Array.from({ length: FILAS_NUEVAS }, () => undefined);
  const sinProfes = !profesores().length;

  openModal(`
    <h3>${esEdicion ? "Editar" : "Agregar"} horario</h3>
    <p class="sub">Una fila por hora de clase; elige la materia y el profesor que la imparte. Ciclo escolar: <b>${esc(state.periodo)}</b>.</p>
    ${sinProfes ? `<p class="aviso">Aún no hay profesores registrados. Dalos de alta en <b>Personal</b> (con sus materias) para poder asignarlos.</p>` : ""}
    <form id="f-hor">
      <div class="form-grid">
        <div class="field"><label>Grupo *</label><input name="grupo" required value="${esc(h.grupo)}" ${h.grupo ? "readonly" : ""} /></div>
        <div class="field"><label>Turno *</label><select name="turno">${TURNOS.map((t) => `<option ${h.turno === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      </div>
      <div class="preview hor-edit-wrap">
        <table class="hor-edit">
          <thead><tr><th>Hora (inicio – fin)</th>${DIAS.map((d) => `<th>${d}</th>`).join("")}<th></th></tr></thead>
          <tbody id="hor-body">${filas.map(filaEditHTML).join("")}</tbody>
        </table>
      </div>
      <button type="button" class="linkish" id="add-fila" style="margin-top:10px">+ Agregar hora</button>
      <p class="error" id="f-err" hidden></p>
      <div class="modal-actions">
        <button type="button" class="btn" data-close>Cancelar</button>
        <button class="btn btn-primary" id="f-guardar">Guardar</button>
      </div>
    </form>`, "wide");

  const body = $("#hor-body");
  $("#add-fila").onclick = () => body.insertAdjacentHTML("beforeend", filaEditHTML());
  body.addEventListener("click", (e) => { if (e.target.closest("[data-del]")) e.target.closest("tr").remove(); });

  body.addEventListener("change", (e) => {
    const sel = e.target.closest("[data-dia]");
    if (!sel) return;
    const celda = sel.closest(".celda-edit");
    const prof = celda.querySelector("[data-prof]");
    const anterior = prof.value;
    const nombre = prof.selectedOptions[0]?.dataset.nombre || "";
    prof.innerHTML = opcionesProfesorHTML(sel.value, { id: anterior, nombre }, false);
    if (!sel.value) prof.value = "";
    celda.querySelector(".prof-wrap").style.display = sel.value ? "" : "none";
    prof.dispatchEvent(new Event("change"));
  });

  const mostrarError = (msg) => { $("#f-err").textContent = msg; $("#f-err").hidden = false; };

  $("#f-hor").onsubmit = async (e) => {
    e.preventDefault();
    $("#f-err").hidden = true;
    const d = Object.fromEntries(new FormData(e.target));
    const grupo = d.grupo.trim();
    if (grupo.includes("/")) return mostrarError("El grupo no puede contener '/'");
    if (!h.grupo && buscarHorario(grupo)?.bloques?.length) {
      return mostrarError(`El grupo ${grupo} ya tiene horario. Búscalo y usa "Editar horario".`);
    }

    const grupoId = grupoIdDe(grupo);
    const previo = buscarHorario(grupo); 

    let bloques;
    try {
      bloques = leerBloques();
      revisarEmpalmes(bloques, previo?.id ?? grupoId);
    } catch (ex) { return mostrarError(ex.message); }

    const entrada = bloques.reduce((m, b) => (b.inicio < m ? b.inicio : m), bloques[0].inicio);
    const salida = bloques.reduce((m, b) => (b.fin > m ? b.fin : m), bloques[0].fin);

    const btn = $("#f-guardar");
    btn.disabled = true;
    try {
      await setDoc(doc(db, "horarios", grupoId), {
        grupo, grupoId, periodoId: state.periodo, turno: d.turno, bloques, entrada, salida,
        actualizadoEn: serverTimestamp(),
      }, { merge: true });

      await setDoc(doc(db, "grupos", grupoId), {
        grupo, grupoId, periodoId: state.periodo, turno: d.turno,
        ...(previo ? {} : { creadoEn: serverTimestamp() }),
        actualizadoEn: serverTimestamp(),
      }, { merge: true });

      if (previo && previo.id !== grupoId) await deleteDoc(doc(db, "horarios", previo.id));

      const uids = [...new Set(bloques.map((b) => b.profesor))];
      await Promise.all(uids.map((uid) => updateDoc(doc(db, "usuarios", uid), {
        grupos: arrayUnion(grupoId), actualizadoEn: serverTimestamp(),
      })));
    } catch (ex) {
      console.error(ex);
      btn.disabled = false;
      return mostrarError("No se pudo guardar (revisa permisos)");
    }

    closeModal();
    grupoActual = grupo;
    $("#grupo-q").value = grupo;
    renderResultado();
    toast("Horario guardado");
  };
}