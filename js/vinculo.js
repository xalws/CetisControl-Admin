import { db } from "./firebase.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export function generarCodigo() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return [...crypto.getRandomValues(new Uint32Array(8))].map((n) => abc[n % abc.length]).join("");
}

export async function leerCodigo(id) {
  const s = await getDoc(doc(db, "alumnos", id, "privado", "vinculo"));
  return s.exists() ? s.data().codigo ?? null : null;
}

export const guardarCodigo = (id, codigo) =>
  setDoc(doc(db, "alumnos", id, "privado", "vinculo"), { codigo, actualizadoEn: serverTimestamp() }, { merge: true });