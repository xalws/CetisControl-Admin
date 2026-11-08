import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { initializeFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyBLBLDR6UA0Mkz2rkYW2f_FYlIZrOdNPPg",
  authDomain: "cetiscontrol.firebaseapp.com",
  projectId: "cetiscontrol",
  storageBucket: "cetiscontrol.firebasestorage.app",
  messagingSenderId: "1030843858197",
  appId: "1:1030843858197:web:b0a269b2dba3691b7ebd1c",
  measurementId: "G-L5MGH8EGXM"
};

// Dominio de los correos del plantel (igual que configuracion/plantel.dominioCorreo)
export const DOMINIO_USUARIOS = "cetis61.mx";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Detecta solo si la red bloquea WebChannel/QUIC y cambia a long polling
export const db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });

/* "maria.lopez" -> "maria.lopez@cetis61.mx"; si ya trae @, se deja igual */
export function usuarioACorreo(u) {
  u = u.trim().toLowerCase();
  return u.includes("@") ? u : `${u}@${DOMINIO_USUARIOS}`;
}
