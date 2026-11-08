/* Diálogo de confirmación reutilizable: const ok = await confirmar({ titulo, texto, boton }) */
import { $, esc } from "./utils.js";
import { openModal, closeModal } from "./modal.js";

export function confirmar({ titulo, texto, boton = "Eliminar" }) {
  return new Promise((resolve) => {
    openModal(`
      <div class="modal-ico">!</div>
      <h3>${esc(titulo)}</h3>
      <p class="sub">${esc(texto)}</p>
      <div class="modal-actions">
        <button class="btn" data-close>Cancelar</button>
        <button class="btn btn-primary" id="confirm-ok">${esc(boton)}</button>
      </div>`, "small");
    $("#modal [data-close]").addEventListener("click", () => resolve(false));
    $("#confirm-ok").onclick = () => { closeModal(); resolve(true); };
  });
}
