/* Login, sesión y control de acceso por rol */
import { auth, db, usuarioACorreo } from "./firebase.js";
import {
  signInWithEmailAndPassword, signOut, onAuthStateChanged, sendPasswordResetEmail,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, toast } from "./utils.js";
import { ROLES_PERMITIDOS, RUTAS_ROL } from "./constants.js";
import { state, clearListeners } from "./state.js";
import { openModal, closeModal } from "./modal.js";
import { router } from "./router.js";

function initTogglePassword() {
  $("#toggle-pass").addEventListener("click", () => {
    const i = $("#login-pass");
    i.type = i.type === "password" ? "text" : "password";
  });
}

function initLoginForm() {
  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#login-error");
    err.hidden = true;
    try {
      await signInWithEmailAndPassword(auth, usuarioACorreo($("#login-user").value), $("#login-pass").value);
    } catch (ex) {
      err.textContent = "Usuario o contraseña incorrectos";
      err.hidden = false;
    }
  });
}

function initForgotPassword() {
  $("#forgot").addEventListener("click", async (e) => {
    e.preventDefault();
    const u = $("#login-user").value;
    if (!u) return toast("Escribe tu usuario primero");
    try {
      await sendPasswordResetEmail(auth, usuarioACorreo(u));
      toast("Te enviamos un correo para restablecer la contraseña");
    } catch { toast("No se pudo enviar el correo"); }
  });
}

function initLogout() {
  $("#btn-logout").addEventListener("click", () => {
    openModal(`
      <div class="modal-ico">⇦</div>
      <h3>¿Cerrar sesión?</h3>
      <p class="sub">Tendrás que volver a iniciar sesión para usar CetisAsiste.</p>
      <div class="modal-actions">
        <button class="btn" data-close>Cancelar</button>
        <button class="btn btn-primary" id="confirm-logout">Cerrar sesión</button>
      </div>`, "small");
    $("#confirm-logout").onclick = async () => { closeModal(); await signOut(auth); };
  });
}

function mostrarLogin() {
  state.currentUser = null;
  state.currentProfile = null;
  clearListeners();
  $("#app-view").hidden = true;
  $("#login-view").hidden = false;
}

async function rechazar(mensaje) {
  await signOut(auth);
  $("#login-error").textContent = mensaje;
  $("#login-error").hidden = false;
}

async function mostrarApp(user) {
  // Solo pasan quienes tengan perfil activo con un rol permitido en /usuarios/{uid}
  let snap;
  try {
    snap = await getDoc(doc(db, "usuarios", user.uid));
  } catch (ex) {
    console.error("No se pudo leer usuarios/" + user.uid, ex.code, ex.message);
    return rechazar("No se pudo leer tu perfil (revisa las reglas de Firestore)");
  }
  const perfil = snap.data();
  if (!snap.exists() || perfil.activo !== true || !ROLES_PERMITIDOS.includes(perfil.rol)) {
    return rechazar("Tu cuenta no tiene acceso al panel administrativo");
  }

  // Configuración del plantel (periodo actual, dominio, etc.)
  try {
    const cfg = await getDoc(doc(db, "configuracion", "plantel"));
    if (cfg.exists()) {
      state.config = cfg.data();
      if (cfg.data().periodoActual) state.periodo = cfg.data().periodoActual;
    }
  } catch (ex) {
    console.warn("No se pudo leer configuracion/plantel; se usa el periodo por defecto", ex.code);
  }

  state.currentUser = user;
  state.currentProfile = perfil;
  $("#user-name").textContent = perfil.nombre || user.email;

  // Menú según el rol: cada pestaña solo aparece a quien tiene permiso
  document.querySelectorAll("nav a[data-route]").forEach((a) => {
    a.hidden = !RUTAS_ROL[a.dataset.route]?.includes(perfil.rol);
  });
  $(".brand-sub").textContent = `${perfil.rol === "enfermeria" ? "Enfermería" : "Control Escolar"} · CETis 61`;

  $("#login-view").hidden = true;
  $("#app-view").hidden = false;
  router();
}

export function initAuth() {
  initTogglePassword();
  initLoginForm();
  initForgotPassword();
  initLogout();
  onAuthStateChanged(auth, (user) => (user ? mostrarApp(user) : mostrarLogin()));
}
