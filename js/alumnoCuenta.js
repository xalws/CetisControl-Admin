import { db, firebaseConfig, usuarioACorreo } from "./firebase.js";
import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const ERRORES = {
  "auth/weak-password": "Firebase exige contraseñas de mínimo 6 caracteres.",
  "auth/invalid-email": "El correo no es válido.",
  "auth/operation-not-allowed": "El acceso con correo y contraseña no está habilitado.",
  "auth/network-request-failed": "Sin conexión. Revisa tu internet.",
};

function authSecundaria() {
  const app = getApps().find((a) => a.name === "secundaria") || initializeApp(firebaseConfig, "secundaria");
  return getAuth(app);
}

export const correoDeAlumno = (matricula, correo = "") => usuarioACorreo((correo || "").trim() || matricula);

export async function crearCuentaAlumno({ matricula, nombre, correo = "" }) {
  const email = correoDeAlumno(matricula, correo);
  if (String(matricula).length < 6) {
    return { ok: false, correo: email, error: `La matrícula ${matricula} tiene menos de 6 caracteres y no puede ser contraseña (mínimo de Firebase).` };
  }
  const sec = authSecundaria();
  let uid;
  try {
    uid = (await createUserWithEmailAndPassword(sec, email, String(matricula))).user.uid;
  } catch (ex) {
    console.error(ex);
    return {
      ok: false, correo: email, code: ex.code, existe: ex.code === "auth/email-already-in-use",
      error: ex.code === "auth/email-already-in-use"
        ? `${email} ya tenía cuenta (su contraseña no se cambió).`
        : ERRORES[ex.code] || `No se pudo crear la cuenta (${ex.code})`,
    };
  }
  try {
    await setDoc(doc(db, "usuarios", uid), {
      activo: true, correo: email, nombre, rol: "alumno",
      noControl: String(matricula), usuario: email.split("@")[0],
      debeCambiarContrasena: true,
      creadoEn: serverTimestamp(), actualizadoEn: serverTimestamp(),
    });
  } catch (ex) {
    console.error(ex);
    await signOut(sec);
    return { ok: false, correo: email, error: "La cuenta se creó pero no se pudo guardar su perfil (revisa permisos)." };
  }
  await signOut(sec);
  return { ok: true, uid, correo: email };
}