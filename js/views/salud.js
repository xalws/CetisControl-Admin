import { db } from "../firebase.js";
import {
  collection, doc, addDoc, updateDoc, writeBatch, query, orderBy, limit, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, esc, norm, toast } from "../utils.js";
import { MOTIVOS_SALIDA } from "../constants.js";
import { state, cache, listen, gruposUnicos } from "../state.js";
import { openModal, closeModal } from "../modal.js";
import { logCambio, historialHTML } from "../historial.js";
import { avisarPadres } from "../avisos.js";

const nombreActual = () => state.currentProfile?.nombre || state.currentUser?.email || "";

const ubic = (a) => (String(a.ubicacion || "fuera").toLowerCase() === "dentro" ? "Dentro" : "Fuera");

function paseVigente(a) {
  const p = a.paseSalida;
  if (!p || p.estado !== "autorizado") return null;
  const f = p.fecha?.toDate ? p.fecha.toDate() : new Date(); 
  return f.toDateString() === new Date().toDateString() ? p : null;
}

async function cancelarPase(id) {
  const a = cache.alumnos.find((x) => x.id === id);
  if (!a || !paseVigente(a)) return;
  try {
    await updateDoc(doc(db, "alumnos", id), {
      "paseSalida.estado": "cancelado",
      "paseSalida.canceladoEn": serverTimestamp(),
      "paseSalida.canceladoPor": state.currentUser.uid,
      actualizadoEn: serverTimestamp(),
    });
  } catch (ex) {
    console.error(ex);
    return toast("No se pudo cancelar el pase (revisa permisos)");
  }
  await logCambio("pase_salud", `${a.nombre}: pase de salida cancelado`, false).catch((ex) => console.warn("historial", ex.code));
  toast("Pase cancelado");
}

function filtrosHTML(f) {
  const grupos = gruposUnicos();
  return `
    <select data-f="grupo"><option value="">Grupo: Todos</option>${grupos.map((g) => `<option ${f.grupo === g ? "selected" : ""}>${esc(g)}</option>`).join("")}</select>
    <select data-f="ubicacion"><option value="">Ubicación: Todas</option><option value="Dentro" ${f.ubicacion === "Dentro" ? "selected" : ""}>Dentro del plantel</option><option value="Fuera" ${f.ubicacion === "Fuera" ? "selected" : ""}>Fuera</option></select>
    <select data-f="salud"><option value="">Salud: Todos</option><option value="1" ${f.salud === "1" ? "selected" : ""}>Activo</option><option value="0" ${f.salud === "0" ? "selected" : ""}>Inactivo por salud</option></select>`;
}

function filtrar(f) {
  const q = norm(f.q);
  return cache.alumnos.filter((a) => {
    const sano = a.activoPorSalud !== false;
    return (!q || norm(a.nombre).includes(q) || norm(a.matricula).includes(q))
      && (!f.grupo || a.grupo === f.grupo)
      && (!f.ubicacion || ubic(a) === f.ubicacion)
      && (!f.salud || (f.salud === "1") === sano);
  });
}

function filaHTML(a) {
  const sano = a.activoPorSalud !== false;
  const dentro = ubic(a) === "Dentro";
  const pase = paseVigente(a);
  return `<tr>
    <td class="mono">${esc(a.matricula)}</td><td class="name">${esc(a.nombre)}</td><td>${esc(a.grupo)}</td>
    <td class="${dentro ? "loc-dentro" : "loc-fuera"}">${dentro ? "Dentro" : "Fuera"}</td>
    <td><span class="switch-wrap"><label class="switch"><input type="checkbox" data-id="${esc(a.id)}" ${sano ? "checked" : ""} /><span class="slider"></span></label>
      <span class="${sano ? "txt-on" : "txt-off"}">${sano ? "Activo" : "Inactivo"}</span></span></td>
    <td class="acciones">${pase
      ? `<span class="badge" title="${esc(pase.detalle || "")}">Salida autorizada · ${esc(pase.motivo)}</span>
         <button class="btn btn-sm" data-cancelar="${esc(a.id)}">Cancelar</button>`
      : `<button class="btn btn-sm btn-primary" data-pase="${esc(a.id)}">Autorizar salida</button>`}</td>
  </tr>`;
}

async function cambiarSalud(id, activo, rerender) {
  const a = cache.alumnos.find((x) => x.id === id);
  if (!a) return;
  try {
    await updateDoc(doc(db, "alumnos", a.id), { activoPorSalud: activo, actualizadoEn: serverTimestamp() });
  } catch (ex) {
    console.error(ex);
    toast("No se pudo cambiar (revisa permisos)");
    return rerender();
  }
  const texto = `${a.nombre} ${activo ? "volvió a activo por salud" : "pasó a inactivo por salud"}`;
  await logCambio("salud", texto, activo).catch((ex) => console.warn("historial", ex.code));
  // Historial propio del alumno (las reglas solo lo permiten a Enfermería con campo "salud")
  try {
    await addDoc(collection(db, "alumnos", a.id, "cambiosDeEstado"), {
      campo: "salud", activo, texto, por: state.currentUser.uid, porNombre: nombreActual(), fecha: serverTimestamp(),
    });
  } catch (ex) { console.warn("cambiosDeEstado", ex.code); }

  const r = await avisarPadres(a, {
    tipo: "estado",
    titulo: activo ? "Estado de salud: activo" : "Estado de salud: inactivo",
    mensaje: `${a.nombre} ${activo ? "puede volver a ingresar al plantel." : "fue marcado como inactivo por salud por Enfermería."}`,
  });
  toast(r.total && !r.enviados ? "Estado guardado (no se pudo avisar a los padres)" : "Estado actualizado");
}

export function vistaSalud() {
  const f = { q: "", grupo: "", ubicacion: "", salud: "" };

  const render = () => {
    $("#filters").innerHTML = filtrosHTML(f);
    document.querySelectorAll("#filters select").forEach((s) => (s.onchange = () => { f[s.dataset.f] = s.value; render(); }));

    const rows = filtrar(f);
    $("#tbody").innerHTML = rows.length
      ? rows.map(filaHTML).join("")
      : `<tr><td colspan="6" class="empty">Sin resultados</td></tr>`;
    $("#count").textContent = `Mostrando ${rows.length} alumnos`;

    document.querySelectorAll("#tbody input[type=checkbox]").forEach((cb) => (cb.onchange = () => cambiarSalud(cb.dataset.id, cb.checked, render)));
    document.querySelectorAll("#tbody [data-pase]").forEach((b) => (b.onclick = () => modalPase(cache.alumnos.find((x) => x.id === b.dataset.pase))));
    document.querySelectorAll("#tbody [data-cancelar]").forEach((b) => (b.onclick = () => cancelarPase(b.dataset.cancelar)));
    pintarHistorial();
  };

  const pintarHistorial = () => {
    $("#hist-pases").innerHTML = historialHTML("pase_salud");
    $("#hist-salud").innerHTML = historialHTML("salud");
  };

  $("#q").oninput = (e) => { f.q = e.target.value; render(); };
  render();
  listen("alumnos", query(collection(db, "alumnos"), orderBy("nombre")), render);
  listen("cambios", query(collection(db, "cambios"), orderBy("fecha", "desc"), limit(60)), pintarHistorial);
}

/* ---------- Autorizar salida ---------- */
export function modalPase(a) {
  if (!a) return;
  const fuera = ubic(a) !== "Dentro";
  openModal(`
    <h3>Autorizar salida</h3>
    <p class="sub">${esc(a.nombre)} · Grupo ${esc(a.grupo)} · ${esc(a.matricula)}</p>
    ${fuera ? `<p class="aviso">Este alumno aparece como <b>fuera</b> del plantel.</p>` : ""}
    <form id="f-pase">
      <div class="form-grid">
        <div class="field full"><label>Motivo *</label><select name="motivo">${MOTIVOS_SALIDA.map((m) => `<option>${esc(m)}</option>`).join("")}</select></div>
        <div class="field full"><label>Observaciones</label><textarea name="detalle" rows="3" maxlength="300" placeholder="Opcional"></textarea></div>
        <div class="full"><label class="check"><input type="checkbox" name="avisar" checked /> Avisar a los padres de familia</label></div>
      </div>
      <p class="error" id="f-err" hidden></p>
      <div class="modal-actions">
        <button type="button" class="btn" data-close>Cancelar</button>
        <button class="btn btn-primary" id="f-guardar">Autorizar salida</button>
      </div>
    </form>`);

  $("#f-pase").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const motivo = fd.get("motivo");
    const detalle = fd.get("detalle").trim();
    const btn = $("#f-guardar");
    btn.disabled = true;

    try {
      const batch = writeBatch(db);
      const estatusRef = doc(collection(db, "alumnos", a.id, "estatus"));
      batch.set(estatusRef, {
        tipo: "pase_salud",
        motivo,
        detalle,
        asignadoPor: state.currentUser.uid,
        asignadoPorNombre: nombreActual(),
        fecha: serverTimestamp(),
        periodoId: state.periodo,
      });
      batch.update(doc(db, "alumnos", a.id), {
        paseSalida: {
          estado: "autorizado",
          motivo,
          detalle,
          fecha: serverTimestamp(),
          por: state.currentUser.uid,
          porNombre: nombreActual(),
          estatusId: estatusRef.id,
        },
        actualizadoEn: serverTimestamp(),
      });
      await batch.commit();
    } catch (ex) {
      console.error(ex);
      btn.disabled = false;
      $("#f-err").textContent = "No se pudo autorizar la salida (revisa permisos)";
      $("#f-err").hidden = false;
      return;
    }

    await logCambio("pase_salud", `${a.nombre}: salida autorizada (${motivo})`, true).catch((ex) => console.warn("historial", ex.code));

    let msg = "Salida autorizada";
    if (fd.get("avisar") === "on") {
      const r = await avisarPadres(a, {
        tipo: "estatus",
        titulo: "Salida autorizada por Enfermería",
        mensaje: `Enfermería autorizó la salida de ${a.nombre}. Motivo: ${motivo}.${detalle ? " " + detalle : ""}`,
      });
      if (!r.total) msg += " (el alumno no tiene padres vinculados, no se envió aviso)";
      else if (r.enviados < r.total) msg += ` (aviso enviado a ${r.enviados} de ${r.total} padres)`;
      else msg += " y padres avisados";
    }
    closeModal();
    toast(msg);
  };
}