import { db } from "./firebase.js";
import {
  collection, doc, getDocs, query, where, writeBatch, updateDoc, deleteField, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export function siguienteGrupo(grupo) {
  const m = /^([1-9])(\d{2})$/.exec(String(grupo).trim());
  if (!m) return undefined;
  return +m[1] >= 6 ? null : `${+m[1] + 1}${m[2]}`;
}

export async function alumnosParaCiclo() {
  const s = await getDocs(collection(db, "alumnos"));
  return s.docs.filter((d) => !d.data().egresado && d.data().cicloPendiente !== true);
}

export async function desactivarPagos(docs, cicloAnterior) {
  for (let i = 0; i < docs.length; i += 400) {
    const batch = writeBatch(db);
    docs.slice(i, i + 400).forEach((d) => batch.update(d.ref, {
      pagado: false, cicloPendiente: true, cicloAnterior, actualizadoEn: serverTimestamp(),
      recursa: deleteField(), grupoRecursa: deleteField(), grupoRecursaId: deleteField(),
      recursaTurno: deleteField(), recursaEntrada: deleteField(), recursaSalida: deleteField(),
      recursaMateria: deleteField(), recursaBloques: deleteField(), recursaAvisoFecha: deleteField(),
    }));
    await batch.commit();
  }
}

/* Egreso / baja: oculta al alumno y bloquea su cuenta */
export async function darDeBaja(a) {
  await updateDoc(doc(db, "alumnos", a.id), {
    activo: false, egresado: true, pagado: false, egresadoEn: serverTimestamp(),
    cicloPendiente: deleteField(), actualizadoEn: serverTimestamp(),
  });
  const u = await getDocs(query(collection(db, "usuarios"), where("noControl", "==", a.id)));
  await Promise.all(u.docs.filter((d) => d.data().rol === "alumno")
    .map((d) => updateDoc(d.ref, { activo: false, actualizadoEn: serverTimestamp() })));
}