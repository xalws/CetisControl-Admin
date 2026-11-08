/* Vista: Anuncios
   Se guardan en la colección "anuncios"; la app los muestra a los roles de "dirigidoA". */
import { db } from "../firebase.js";
import {
  collection, doc, addDoc, updateDoc, deleteDoc, query, orderBy, limit, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, esc, toast, fmtFecha } from "../utils.js";
import { AREAS_ANUNCIO, DESTINATARIOS } from "../constants.js";
import { state, cache, listen } from "../state.js";
import { openModal, closeModal } from "../modal.js";
import { confirmar } from "../confirm.js";

const ETIQUETA = { padre: "Padres", alumno: "Alumnos", profesor: "Profesores", prefecto: "Prefectos" };

function anuncioHTML(a) {
  return `<article class="anuncio ${a.destacado ? "destacado" : ""}">
    <div class="anuncio-top">
      <div><h3>${esc(a.titulo)}</h3><small>${esc(fmtFecha(a.fecha))}${a.publicadoPorNombre ? " · " + esc(a.publicadoPorNombre) : ""}</small></div>
      ${a.destacado ? `<span class="pill amber">Destacado</span>` : ""}
    </div>
    <p>${esc(a.texto)}</p>
    <div class="anuncio-foot">
      <div class="tags">
        ${a.area ? `<span class="tag area">${esc(a.area)}</span>` : ""}
        ${(a.dirigidoA || []).map((r) => `<span class="tag">${esc(ETIQUETA[r] || r)}</span>`).join("")}
      </div>
      <div class="acciones">
        <button class="btn btn-sm" data-edit="${esc(a.id)}">Editar</button>
        <button class="btn btn-sm btn-danger" data-del="${esc(a.id)}">Eliminar</button>
      </div>
    </div>
  </article>`;
}

async function eliminar(a) {
  if (!a) return;
  const ok = await confirmar({
    titulo: "¿Eliminar este anuncio?",
    texto: `"${a.titulo || ""}" dejará de mostrarse en la app.`,
  });
  if (!ok) return;
  try {
    await deleteDoc(doc(db, "anuncios", a.id));
    toast("Anuncio eliminado");
  } catch (ex) {
    console.error(ex);
    toast("No se pudo eliminar (revisa permisos)");
  }
}

export function vistaAnuncios() {
  const render = () => {
    $("#lista").innerHTML = cache.anuncios.length
      ? cache.anuncios.map(anuncioHTML).join("")
      : `<div class="table-card"><p class="empty">Aún no hay anuncios. Publica el primero.</p></div>`;
    document.querySelectorAll("#lista [data-edit]").forEach((b) => (b.onclick = () => modalAnuncio(cache.anuncios.find((x) => x.id === b.dataset.edit))));
    document.querySelectorAll("#lista [data-del]").forEach((b) => (b.onclick = () => eliminar(cache.anuncios.find((x) => x.id === b.dataset.del))));
  };

  $("#btn-add").onclick = () => modalAnuncio();
  render();
  listen("anuncios", query(collection(db, "anuncios"), orderBy("fecha", "desc"), limit(50)), render);
}

/* ---------- Publicar / editar ---------- */
export function modalAnuncio(a = null) {
  const edit = !!a;
  const idsWeb = DESTINATARIOS.map((d) => d.id);
  const seleccionados = edit ? a.dirigidoA || [] : idsWeb;
  // roles que ya traía el anuncio y que esta pantalla no ofrece (p. ej. profesor, prefecto): se conservan
  const extras = seleccionados.filter((r) => !idsWeb.includes(r));
  const areas = a?.area && !AREAS_ANUNCIO.includes(a.area) ? [...AREAS_ANUNCIO, a.area] : AREAS_ANUNCIO;

  openModal(`
    <h3>${edit ? "Editar" : "Publicar"} anuncio</h3>
    <p class="sub">${edit ? "Los cambios se ven en la app al instante." : "Se mostrará en la app a quienes elijas abajo."}</p>
    <form id="f-anuncio">
      <div class="form-grid">
        <div class="field full"><label>Título *</label><input name="titulo" required maxlength="120" value="${esc(a?.titulo)}" /></div>
        <div class="field full"><label>Mensaje *</label><textarea name="texto" required maxlength="500" rows="4">${esc(a?.texto)}</textarea></div>
        <div class="field full"><label>Área que publica</label><select name="area">${areas.map((x) => `<option ${(a?.area || areas[0]) === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></div>
        <div class="full">
          <label class="lbl">Dirigido a *</label>
          <div class="checks">${DESTINATARIOS.map((d) => `<label class="check"><input type="checkbox" name="dest" value="${d.id}" ${seleccionados.includes(d.id) ? "checked" : ""} /> ${d.label}</label>`).join("")}</div>
        </div>
        <div class="full"><label class="check"><input type="checkbox" name="destacado" ${a?.destacado ? "checked" : ""} /> Marcar como destacado</label></div>
      </div>
      <p class="error" id="f-err" hidden></p>
      <div class="modal-actions">
        <button type="button" class="btn" data-close>Cancelar</button>
        <button class="btn btn-primary" id="f-guardar">${edit ? "Guardar" : "Publicar"}</button>
      </div>
    </form>`);

  const mostrarError = (msg) => { $("#f-err").textContent = msg; $("#f-err").hidden = false; };

  $("#f-anuncio").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const dest = f.getAll("dest");
    if (!dest.length) return mostrarError("Elige al menos un destinatario");

    const datos = {
      titulo: f.get("titulo").trim(),
      texto: f.get("texto").trim(),
      area: f.get("area"),
      destacado: f.get("destacado") === "on",
      dirigidoA: [...new Set([...dest, ...extras])],
    };
    const btn = $("#f-guardar");
    btn.disabled = true;
    try {
      if (edit) {
        await updateDoc(doc(db, "anuncios", a.id), { ...datos, actualizadoEn: serverTimestamp() });
      } else {
        await addDoc(collection(db, "anuncios"), {
          ...datos,
          fecha: serverTimestamp(),
          publicadoPor: state.currentUser.uid,
          publicadoPorNombre: state.currentProfile?.nombre || state.currentUser.email || "",
        });
      }
    } catch (ex) {
      console.error(ex);
      btn.disabled = false;
      return mostrarError("No se pudo guardar (revisa permisos)");
    }
    closeModal();
    toast(edit ? "Anuncio actualizado" : "Anuncio publicado");
  };
}
