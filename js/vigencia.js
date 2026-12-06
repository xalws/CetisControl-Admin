import { Timestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export const MESES_VIGENCIA = 6;

export const textoFecha = (d) => d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });

// Campos a guardar
export function nuevaVigencia(desde = new Date()) {
  const d = new Date(desde);
  d.setMonth(d.getMonth() + MESES_VIGENCIA);
  return { vigenciaHasta: Timestamp.fromDate(d), vigencia: textoFecha(d) };
}

export const fechaVigencia = (a) => a.vigenciaHasta?.toDate?.() ?? null;

export const vigenciaVencida = (a) => {
  const f = fechaVigencia(a);
  return !!f && f.getTime() < Date.now();
};

export const pagoActivo = (a) => a.pagado !== false && !vigenciaVencida(a);