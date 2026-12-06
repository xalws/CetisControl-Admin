/* Vista: Calendario escolar
   - Colección "eventos" (ya permitida en tus reglas: leen cuentas activas, escribe control_escolar).
   - Documento: { titulo, tipo, inicio:"YYYY-MM-DD", fin:"YYYY-MM-DD", descripcion, dirigidoA:[...],
                  creadoPor, creadoEn, actualizadoEn }
   - Fechas como texto "YYYY-MM-DD" para evitar errores de zona horaria. */
import { db } from "../firebase.js";
import {
  collection, doc, addDoc, updateDoc, deleteDoc, query, orderBy, onSnapshot, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, esc, toast } from "../utils.js";
import { state } from "../state.js";
import { openModal, closeModal } from "../modal.js";

const TIPOS = {
  vacaciones: "Vacaciones",
  suspension: "Suspensión de clases",
  evento: "Evento",
  examen: "Exámenes",
  tramite: "Inscripciones / trámites",
  otro: "Otro",
};
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const hoyISO = () => { const t = new Date(); return iso(t.getFullYear(), t.getMonth(), t.getDate()); };
const esAdmin = () => state.currentProfile?.rol === "control_escolar";
const fechaLarga = (s) => new Date(s + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
const rango = (e) => (e.fin && e.fin !== e.inicio ? `${fechaLarga(e.inicio)} – ${fechaLarga(e.fin)}` : fechaLarga(e.inicio));

let eventos = [];

export function vistaCalendario() {
  const hoy = new Date();
  let año = hoy.getFullYear();
  let mes = hoy.getMonth();

  const eventosDe = (dia) => eventos.filter((e) => e.inicio <= dia && (e.fin || e.inicio) >= dia);

  const render = () => {
    $("#cal-titulo").textContent = new Date(año, mes, 1).toLocaleDateString("es-MX", { month: "long", year: "numeric" });

    const primero = (new Date(año, mes, 1).getDay() + 6) % 7; // lunes = 0
    const total = new Date(año, mes + 1, 0).getDate();
    const celdas = Math.ceil((primero + total) / 7) * 7;
    let html = DIAS.map((d) => `<div class="cal-dow">${d}</div>`).join("");

    for (let i = 0; i < celdas; i++) {
      const f = new Date(año, mes, 1 - primero + i);
      const dia = iso(f.getFullYear(), f.getMonth(), f.getDate());
      const otro = f.getMonth() !== mes;
      const finde = i % 7 >= 5;
      const evs = eventosDe(dia);
      html += `<div class="cal-dia ${otro ? "otro" : ""} ${finde ? "finde" : ""} ${dia === hoyISO() ? "hoy" : ""}" ${esAdmin() ? `data-add="${dia}"` : ""}>
        <span class="num">${f.getDate()}</span>
        ${evs.slice(0, 3).map((e) => `<button class="cal-ev t-${esc(e.tipo)}" data-ev="${esc(e.id)}" title="${esc(e.titulo)}">${esc(e.titulo)}</button>`).join("")}
        ${evs.length > 3 ? `<small>+${evs.length - 3} más</small>` : ""}
      </div>`;
    }
    $("#cal-grid").innerHTML = html;

    document.querySelectorAll("#cal-grid [data-ev]").forEach((b) => (b.onclick = (ev) => {
      ev.stopPropagation();
      modalEvento(eventos.find((x) => x.id === b.dataset.ev));
    }));
    document.querySelectorAll("#cal-grid [data-add]").forEach((c) => (c.onclick = () => modalEvento(null, c.dataset.add)));

    const prox = eventos.filter((e) => (e.fin || e.inicio) >= hoyISO()).slice(0, 12);
    $("#cal-lista").innerHTML = prox.length
      ? prox.map((e) => `<div class="cal-item">
          <div class="fecha">${esc(rango(e))}</div>
          <div class="info">${esc(e.titulo)}<small>${esc(e.descripcion || "")}</small></div>
          <span class="cal-tag t-${esc(e.tipo)}">${esc(TIPOS[e.tipo] || "Otro")}</span>
          ${esAdmin() ? `<button class="btn btn-sm" data-edit="${esc(e.id)}">Editar</button>` : ""}
        </div>`).join("")
      : `<p class="empty">No hay fechas próximas</p>`;
    document.querySelectorAll("#cal-lista [data-edit]").forEach((b) => (b.onclick = () => modalEvento(eventos.find((x) => x.id === b.dataset.edit))));
  };

  $("#cal-prev").onclick = () => { mes--; if (mes < 0) { mes = 11; año--; } render(); };
  $("#cal-next").onclick = () => { mes++; if (mes > 11) { mes = 0; año++; } render(); };
  $("#cal-hoy").onclick = () => { año = hoy.getFullYear(); mes = hoy.getMonth(); render(); };
  $("#cal-nuevo").hidden = !esAdmin();
  $("#cal-nuevo").onclick = () => modalEvento(null);

  render();
  // Escucha propia (no depende de cache/listen de state.js); se cierra sola al salir de la vista
  const unsub = onSnapshot(query(collection(db, "eventos"), orderBy("inicio")), (snap) => {
    if (!document.getElementById("cal-grid")) return unsub();
    eventos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    render();
  }, (ex) => { console.error(ex); toast("No se pudo cargar el calendario"); });
}

/* ---------- Agregar / editar ---------- */
function modalEvento(e, diaInicial) {
  if (!esAdmin()) {
    if (!e) return;
    return openModal(`<h3>${esc(e.titulo)}</h3>
      <p class="sub">${esc(TIPOS[e.tipo] || "Otro")} · ${esc(rango(e))}</p>
      <p>${esc(e.descripcion || "")}</p>
      <div class="modal-actions"><button class="btn" data-close>Cerrar</button></div>`);
  }
  const ini = e?.inicio || diaInicial || hoyISO();
  openModal(`
    <h3>${e ? "Editar fecha" : "Agregar fecha"}</h3>
    <form id="f-cal">
      <div class="form-grid">
        <div class="field full"><label>Título *</label><input name="titulo" required maxlength="80" value="${esc(e?.titulo || "")}" placeholder="Ej. Vacaciones de invierno" /></div>
        <div class="field full"><label>Tipo *</label><select name="tipo">${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}" ${(e?.tipo || "evento") === k ? "selected" : ""}>${v}</option>`).join("")}</select></div>
        <div class="field"><label>Desde *</label><input type="date" name="inicio" required value="${esc(ini)}" /></div>
        <div class="field"><label>Hasta</label><input type="date" name="fin" value="${esc(e?.fin && e.fin !== e.inicio ? e.fin : "")}" /></div>
        <div class="field full"><label>Descripción</label><textarea name="descripcion" rows="3" maxlength="300" placeholder="Opcional">${esc(e?.descripcion || "")}</textarea></div>
        <div class="full"><label class="check"><input type="checkbox" name="avisar" ${e ? "" : "checked"} /> Publicar también como anuncio para padres</label></div>
      </div>
      <p class="error" id="f-err" hidden></p>
      <div class="modal-actions">
        ${e ? `<button type="button" class="btn" id="f-borrar" style="margin-right:auto;color:#9b1c1c">Eliminar</button>` : ""}
        <button type="button" class="btn" data-close>Cancelar</button>
        <button class="btn btn-primary" id="f-guardar">Guardar</button>
      </div>
    </form>`);

  const error = (t) => { $("#f-err").textContent = t; $("#f-err").hidden = false; $("#f-guardar").disabled = false; };

  $("#f-cal").onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const inicio = fd.get("inicio");
    const fin = fd.get("fin") || inicio;
    if (fin < inicio) return error("La fecha final no puede ser anterior a la inicial");
    $("#f-guardar").disabled = true;
    const datos = {
      titulo: fd.get("titulo").trim(),
      tipo: fd.get("tipo"),
      inicio, fin,
      descripcion: fd.get("descripcion").trim(),
      actualizadoEn: serverTimestamp(),
    };
    try {
      if (e) await updateDoc(doc(db, "eventos", e.id), datos);
      else await addDoc(collection(db, "eventos"), { ...datos, creadoPor: state.currentUser.uid, creadoEn: serverTimestamp() });
    } catch (ex) {
      console.error(ex);
      return error("No se pudo guardar (revisa permisos)");
    }
    if (fd.get("avisar") === "on") {
      try {
        await addDoc(collection(db, "anuncios"), {
          titulo: datos.titulo,
          mensaje: `${TIPOS[datos.tipo]}: ${rango(datos)}.${datos.descripcion ? " " + datos.descripcion : ""}`,
          area: "Control escolar",
          dirigidoA: ["padre", "alumno"],
          fecha: serverTimestamp(),
          creadoPor: state.currentUser.uid,
        });
      } catch (ex) { console.warn("anuncio", ex.code); toast("Fecha guardada (no se pudo publicar el anuncio)"); closeModal(); return; }
    }
    closeModal();
    toast("Calendario actualizado");
  };

  if (e) $("#f-borrar").onclick = async () => {
    if (!confirm(`¿Eliminar "${e.titulo}"?`)) return;
    try { await deleteDoc(doc(db, "eventos", e.id)); closeModal(); toast("Fecha eliminada"); }
    catch (ex) { console.error(ex); error("No se pudo eliminar (revisa permisos)"); }
  };
}