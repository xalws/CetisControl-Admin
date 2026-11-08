/* Avisos personales a los padres de un alumno: usuarios/{uid}/notificaciones
   Las reglas exigen que el uid esté en alumnos/{id}.padres y que el aviso tenga esta forma exacta. */
import { db } from "./firebase.js";
import { collection, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { state } from "./state.js";

export async function avisarPadres(alumno, { tipo, titulo, mensaje }) {
  const padres = Array.isArray(alumno.padres) ? alumno.padres : [];
  let enviados = 0;
  for (const uid of padres) {
    try {
      await addDoc(collection(db, "usuarios", uid, "notificaciones"), {
        tipo,
        titulo: String(titulo).slice(0, 120),
        mensaje: String(mensaje).slice(0, 500),
        fecha: serverTimestamp(),
        leida: false,
        alumnoId: alumno.id,
        creadaPor: state.currentUser.uid,
      });
      enviados++;
    } catch (ex) {
      console.warn("No se pudo avisar a", uid, ex.code);
    }
  }
  return { total: padres.length, enviados };
}
