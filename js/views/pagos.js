import { db } from "../firebase.js";
import {
  collection,
  doc,
  updateDoc,
  deleteField,
  query,
  orderBy,
  limit,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, esc, norm, toast } from "../utils.js";
import { cache, listen, gruposUnicos, grupoIdDe } from "../state.js";
import { openModal, closeModal } from "../modal.js";
import { siguienteGrupo, darDeBaja } from "../promocion.js";
import { logCambio, historialHTML } from "../historial.js";
import {
  nuevaVigencia,
  pagoActivo,
  vigenciaVencida,
  fechaVigencia,
  textoFecha,
} from "../vigencia.js";

const venciendo = new Set();

function filtrosHTML(f) {
  const grupos = gruposUnicos();
  return `
    <select data-f="grupo"><option value="">Grupo: Todos</option>${grupos.map((g) => `<option ${f.grupo === g ? "selected" : ""}>${esc(g)}</option>`).join("")}</select>
    <select data-f="estado"><option value="">Estado: Todos</option><option value="1" ${f.estado === "1" ? "selected" : ""}>Activo</option><option value="0" ${f.estado === "0" ? "selected" : ""}>Inactivo</option></select>`;
}

function filtrarAlumnos(f) {
  const q = norm(f.q);
  return cache.alumnos.filter(
    (a) =>
      (!q || norm(a.nombre).includes(q) || norm(a.matricula).includes(q)) &&
      (!f.grupo || a.grupo === f.grupo) &&
      (!f.estado || (f.estado === "1") === pagoActivo(a)),
  );
}

function filaPagoHTML(a) {
  const activo = pagoActivo(a);
  const vencida = vigenciaVencida(a);
  const f = fechaVigencia(a);
  const sig = a.cicloPendiente ? siguienteGrupo(a.grupo) : undefined;
  const nota = !a.cicloPendiente
    ? ""
    : sig
      ? ` · pasará a ${sig}`
      : sig === null
        ? " · último semestre"
        : "";
  const estado =
    (activo
      ? "Activo"
      : vencida
        ? "Inactivo · vigencia vencida"
        : a.cicloPendiente
          ? "Inactivo · ciclo nuevo sin pago"
          : "Inactivo") + nota;
  return `<tr>
    <td class="mono">${esc(a.matricula)}</td><td class="name">${esc(a.nombre)}</td><td>${esc(a.grupo)}</td>
    <td class="${vencida ? "txt-off" : ""}">${f ? esc(textoFecha(f)) : "—"}</td>
    <td><span class="switch-wrap"><label class="switch"><input type="checkbox" data-id="${esc(a.id)}" ${activo ? "checked" : ""} /><span class="slider"></span></label>
    <span class="${activo ? "txt-on" : "txt-off"}">${estado}</span></span></td></tr>`;
}

async function cambiarPago(id, activo, rerender) {
  const a = cache.alumnos.find((x) => x.id === id);
  if (!a) return;
  let extra = {};
  let avance = "";
  if (activo && a.cicloPendiente) {
    const sig = siguienteGrupo(a.grupo);
    if (sig === null) {
      rerender();
      return modalUltimoSemestre(a, rerender);
    }
    if (sig) {
      extra = {
        grupo: sig,
        grupoId: grupoIdDe(sig),
        cicloPendiente: deleteField(),
      };
      avance = ` Grupo ${a.grupo} → ${sig}.`;
    } else extra = { cicloPendiente: deleteField() };
  }
  try {
    // Activar renueva la vigencia 6 meses
    await updateDoc(
      doc(db, "alumnos", a.id),
      activo
        ? {
            pagado: true,
            ...nuevaVigencia(),
            ...extra,
            actualizadoEn: serverTimestamp(),
          }
        : { pagado: false, actualizadoEn: serverTimestamp() },
    );
  } catch (ex) {
    console.error(ex);
    toast("No se pudo cambiar (revisa permisos)");
    return rerender();
  }
  await logCambio(
    "pago",
    `${a.nombre} ${activo ? "volvió a activo (vigencia renovada 6 meses)" : "pasó a inactivo"}`,
    activo,
  ).catch((ex) => console.warn("historial", ex.code));
  toast(
    activo
      ? `Alumno activo: vigencia renovada 6 meses.${avance}`
      : "Alumno inactivo",
  );
}

// Se da de baja o recursa el mismo grupo 
function modalUltimoSemestre(a, rerender) {
  openModal(
    `
    <h3>Último semestre</h3>
    <p class="sub"><b>${esc(a.nombre)}</b> (grupo ${esc(a.grupo)}) ya no tiene un siguiente grado.</p>
    <p class="aviso">Dar de baja desactiva su cuenta y deja de mostrarse en la plataforma (padres incluidos).</p>
    <p class="error" id="f-err" hidden></p>
    <div class="modal-actions" style="flex-wrap:wrap">
      <button type="button" class="btn" data-close>Cancelar</button>
      <button type="button" class="btn" id="u-recursa">Reactivar en el mismo grupo</button>
      <button type="button" class="btn btn-primary" id="u-baja">Dar de baja (egreso)</button>
    </div>`,
    "small",
  );
  const fallo = (ex) => {
    console.error(ex);
    $("#f-err").textContent = "No se pudo guardar (revisa permisos)";
    $("#f-err").hidden = false;
  };
  $("#u-baja").onclick = async () => {
    if (!confirm(`¿Dar de baja a ${a.nombre}?`)) return;
    try {
      await darDeBaja(a);
    } catch (ex) {
      return fallo(ex);
    }
    await logCambio(
      "pago",
      `${a.nombre}: egresó, cuenta desactivada`,
      false,
    ).catch(() => {});
    closeModal();
    toast("Alumno dado de baja");
  };
  $("#u-recursa").onclick = async () => {
    try {
      await updateDoc(doc(db, "alumnos", a.id), {
        pagado: true,
        ...nuevaVigencia(),
        grupoId: grupoIdDe(a.grupo),
        cicloPendiente: deleteField(),
        actualizadoEn: serverTimestamp(),
      });
    } catch (ex) {
      return fallo(ex);
    }
    await logCambio(
      "pago",
      `${a.nombre} volvió a activo en el mismo grupo ${a.grupo}`,
      true,
    ).catch(() => {});
    closeModal();
    toast("Alumno activo en el mismo grupo");
  };
}

// Los que ya vencieron se guardan como inactivos
function marcarVencidos() {
  cache.alumnos
    .filter(
      (a) => a.pagado !== false && vigenciaVencida(a) && !venciendo.has(a.id),
    )
    .forEach((a) => {
      venciendo.add(a.id);
      updateDoc(doc(db, "alumnos", a.id), {
        pagado: false,
        vencidoEn: serverTimestamp(),
        actualizadoEn: serverTimestamp(),
      })
        .then(() =>
          logCambio(
            "pago",
            `${a.nombre}: la vigencia venció, pasó a inactivo`,
            false,
          ),
        )
        .catch((ex) => {
          venciendo.delete(a.id);
          console.warn("vencimiento", ex.code);
        });
    });
}

export function vistaPagos() {
  const f = { q: "", grupo: "", estado: "" };

  const render = () => {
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
      ? rows.map(filaPagoHTML).join("")
      : `<tr><td colspan="5" class="empty">Sin resultados</td></tr>`;

    document.querySelectorAll("#tbody input[type=checkbox]").forEach((cb) => {
      cb.onchange = () => cambiarPago(cb.dataset.id, cb.checked, render);
    });
    $("#hist").innerHTML = historialHTML("pago");
    marcarVencidos();
  };

  $("#q").oninput = (e) => {
    f.q = e.target.value;
    render();
  };
  listen(
    "alumnos",
    query(collection(db, "alumnos"), orderBy("nombre")),
    render,
  );
  listen(
    "cambios",
    query(collection(db, "cambios"), orderBy("fecha", "desc"), limit(40)),
    () => ($("#hist").innerHTML = historialHTML("pago")),
  );
}
