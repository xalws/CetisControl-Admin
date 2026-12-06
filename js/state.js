/* Estado global, caché de datos y listeners de Firestore */
import { onSnapshot } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { toast } from "./utils.js";

// Objeto para poder reasignar desde otros módulos.
// periodo se sobrescribe al iniciar sesión con configuracion/plantel.periodoActual.
export const state = { currentUser: null, currentProfile: null, config: null, periodo: "2026-2027-1" };

export const cache = {
  alumnos: [], practicantes: [], cambios: [], horarios: [], registros: [], personal: [], anuncios: [], estatus: [],
};

/* "102" -> "2026-2027-1_102" (formato de grupoId que usan la app y las reglas) */
export const grupoIdDe = (grupo) => `${state.periodo}_${String(grupo).trim()}`;

/* "2026-2027-1_102" -> "102" */
export const grupoCorto = (id = "") => {
  const s = String(id);
  return s.includes("_") ? s.split("_").slice(1).join("_") : s;
};

/* Los alumnos creados desde la app pueden traer noControl/grupoId/turno en minúsculas:
   se normalizan para que la web los muestre igual que los suyos. */
function normalizarAlumno(a) {
  a.matricula ??= a.noControl ?? a.id;
  a.grupo ??= a.grupoId ? grupoCorto(a.grupoId) : "";
  if (typeof a.turno === "string" && a.turno) a.turno = a.turno[0].toUpperCase() + a.turno.slice(1).toLowerCase();
  return a;
}

let unsubs = [];

export function clearListeners() {
  unsubs.forEach((u) => u());
  unsubs = [];
}

export function listen(name, q, onData) {
  const un = onSnapshot(q, (snap) => {
    cache[name] = snap.docs.map((d) => ({ id: d.id, _padre: d.ref.parent.parent?.id ?? null, ...d.data() }));
    if (name === "alumnos") cache[name] = cache[name].filter((a) => !a.egresado).map(normalizarAlumno);
    onData();
  }, (err) => {
    console.error(`[${name}]`, err.code, err.message);
    toast(`Error en "${name}": ${err.code}`);
  });
  unsubs.push(un);
}

export function gruposUnicos() {
  return [...new Set(cache.alumnos.map((a) => a.grupo).filter(Boolean))].sort();
}