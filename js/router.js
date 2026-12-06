import { $ } from "./utils.js";
import { state, clearListeners } from "./state.js";
import { vistaAlumnos } from "./views/alumnos.js";
import { vistaPagos } from "./views/pagos.js";
import { vistaPracticantes } from "./views/practicantes.js";
import { vistaHorarios } from "./views/horarios.js";
import { vistaRegistros } from "./views/registros.js";
import { vistaPersonal } from "./views/personal.js";
import { vistaAnuncios } from "./views/anuncios.js";
import { vistaSalud } from "./views/salud.js";
import { vistaCalendario } from "./views/calendario.js";
import { pintarCiclo } from "./ciclo.js";
import { RUTAS_ROL } from "./constants.js";

const routes = {
  alumnos: vistaAlumnos,
  pagos: vistaPagos,
  practicantes: vistaPracticantes,
  horarios: vistaHorarios,
  registros: vistaRegistros,
  personal: vistaPersonal,
  anuncios: vistaAnuncios,
  salud: vistaSalud,
  calendario: vistaCalendario,
};

const htmlCache = {};
let navId = 0;

async function cargarHTML(name) {
  if (!htmlCache[name]) {
    const res = await fetch(`views/${name}.html`);
    if (!res.ok) throw new Error(`No se pudo cargar views/${name}.html`);
    htmlCache[name] = await res.text();
  }
  return htmlCache[name];
}

export async function router() {
  if (!state.currentUser) return;
  let view = (location.hash || "#alumnos").slice(1);
  if (!routes[view]) view = "alumnos";
  if (!RUTAS_ROL[view]?.includes(state.currentProfile?.rol)) view = "alumnos";
  const id = ++navId;
  pintarCiclo(router);

  document
    .querySelectorAll("nav a")
    .forEach((a) => a.classList.toggle("active", a.dataset.route === view));
  clearListeners();

  const html = await cargarHTML(view);
  if (id !== navId) return;
  $("#main").innerHTML = html;
  routes[view]();
}
