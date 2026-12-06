import { db } from "./firebase.js";
import {
  doc,
  setDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, esc, toast } from "./utils.js";
import { state } from "./state.js";
import { alumnosParaCiclo, desactivarPagos } from "./promocion.js";
import { openModal, closeModal } from "./modal.js";

const FORMATO = /^(\d{4})-(\d{4})-([12])$/;

export function pintarCiclo(alCambiar = () => {}) {
  const box = $("#ciclo-box");
  if (!box) return;
  const puede = state.currentProfile?.rol === "control_escolar";
  box.innerHTML = `<small>Ciclo escolar</small><b>${esc(state.periodo)}</b>${puede ? `<button type="button" class="linkish" id="ciclo-cambiar">Cambiar</button>` : ""}`;
  if (puede) $("#ciclo-cambiar").onclick = () => modalCiclo(alCambiar);
}

function modalCiclo(alCambiar) {
  openModal(
    `
    <h3>Ciclo escolar</h3>
    <p class="sub">Formato <b>AAAA-AAAA-S</b>, por ejemplo <b>2026-2027-2</b> (S = 1 de agosto a enero, 2 de febrero a julio).</p>
    <p class="aviso">Los grupos y horarios nuevos se guardarán en este ciclo. Los alumnos que ya existen conservan el grupo del ciclo anterior hasta que los edites.</p>
    <form id="f-ciclo">
      <div class="field"><label>Ciclo actual *</label><input name="p" required value="${esc(state.periodo)}" placeholder="2026-2027-2" /></div>
      <label class="check" style="margin-top:10px"><input type="checkbox" name="reiniciar" checked /> Desactivar el pago de todos los alumnos (nuevo ciclo)</label>
      <small class="hint">Cada alumno quedará inactivo hasta que se registre su pago; al activarlo se renueva su vigencia y su grupo sube de grado (102 → 202). Desmárcalo solo para corregir un error de captura del ciclo.</small>
      <p class="error" id="f-err" hidden></p>
      <div class="modal-actions">
        <button type="button" class="btn" data-close>Cancelar</button>
        <button class="btn btn-primary">Guardar</button>
      </div>
    </form>`,
    "small",
  );
  $("#f-ciclo").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const p = fd.get("p").trim();
    const reiniciar = fd.get("reiniciar") === "on";
    const m = FORMATO.exec(p);
    const error = (t) => {
      $("#f-err").textContent = t;
      $("#f-err").hidden = false;
    };
    if (!m) return error("Usa el formato AAAA-AAAA-S (ej. 2026-2027-2)");
    if (+m[2] !== +m[1] + 1)
      return error("El segundo año debe ser el siguiente al primero");
    if (p === state.periodo) return closeModal();
    const btn = e.target.querySelector(".btn-primary");
    let afectados = [];
    try {
      if (reiniciar) {
        afectados = await alumnosParaCiclo();
        if (
          !confirm(
            `Cambiar al ciclo ${p} desactivará el pago de ${afectados.length} alumnos hasta que paguen. ¿Continuar?`,
          )
        )
          return;
      }
      btn.disabled = true;
      btn.textContent = "Guardando…";
      await setDoc(
        doc(db, "configuracion", "plantel"),
        { periodoActual: p, actualizadoEn: serverTimestamp() },
        { merge: true },
      );
      if (reiniciar) await desactivarPagos(afectados, state.periodo);
    } catch (ex) {
      console.error(ex);
      btn.disabled = false;
      btn.textContent = "Guardar";
      return error(
        "No se pudo completar (revisa permisos). Si el ciclo cambió pero faltaron alumnos, vuelve a hacer el cambio con otro ciclo o revisa Estado de pago.",
      );
    }
    state.periodo = p;
    if (state.config) state.config.periodoActual = p;
    closeModal();
    toast(
      reiniciar
        ? `Ciclo ${p}: ${afectados.length} alumnos pendientes de pago`
        : `Ciclo escolar: ${p}`,
    );
    pintarCiclo(alCambiar);
    alCambiar();
  };
}
