import { db, auth, firebaseConfig, usuarioACorreo } from "../firebase.js";
import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  collection, doc, setDoc, updateDoc, deleteDoc, deleteField, query, where, serverTimestamp, Timestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, esc, norm, toast } from "../utils.js";
import { ROLES_PERSONAL, MATERIAS } from "../constants.js";
import { state, cache, listen, grupoIdDe, grupoCorto } from "../state.js";
import { openModal, closeModal } from "../modal.js";
import { confirmar } from "../confirm.js";

let rerender = () => {};

const ERRORES_AUTH = {
  "auth/email-already-in-use": "Ese usuario ya tiene cuenta en la base de datos. Si eliminaste a la persona antes, consulta en mantenimiento.",
  "auth/weak-password": "La contraseña es muy débil (mínimo 8 caracteres).",
  "auth/invalid-email": "El usuario o correo no es válido.",
  "auth/operation-not-allowed": "El acceso con correo y contraseña no está habilitado",
  "auth/network-request-failed": "Sin conexión. Revisa tu internet e inténtalo de nuevo.",
};

/* Segunda instancia de Firebase solo para crear cuentas: así la sesión del administrador no se cierra */
function authSecundaria() {
  const app = getApps().find((a) => a.name === "secundaria") || initializeApp(firebaseConfig, "secundaria");
  return getAuth(app);
}

function passwordTemporal() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  return [...crypto.getRandomValues(new Uint32Array(10))].map((n) => abc[n % abc.length]).join("");
}

const parseGrupos = (txt) => (txt || "").split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);

/* ---------- Lista ---------- */
function filtrosHTML(f) {
  return `<select data-f="rol"><option value="">Rol: Todos</option>${Object.entries(ROLES_PERSONAL)
    .map(([id, label]) => `<option value="${id}" ${f.rol === id ? "selected" : ""}>${label}</option>`).join("")}</select>`;
}

function filtrar(f) {
  const q = norm(f.q);
  return cache.personal
    .filter((p) => (!q || norm(p.nombre).includes(q) || norm(p.correo).includes(q)) && (!f.rol || p.rol === f.rol))
    .sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), "es"));
}

function filaHTML(p) {
  const act = p.activo === true;
  const grupos = p.rol === "profesor" ? (p.grupos || []).map(grupoCorto).join(", ") : "";
  const materias = p.rol === "profesor" ? (p.materias || []).join(", ") : "";
  return `<tr>
    <td class="name">${esc(p.nombre)}</td>
    <td class="mono">${esc(p.correo)}</td>
    <td><span class="pill gray">${esc(ROLES_PERSONAL[p.rol] || p.rol)}</span></td>
    <td>${esc(grupos || "—")}</td>
    <td>${esc(materias || "—")}</td>
    <td><span class="switch-wrap"><label class="switch"><input type="checkbox" data-id="${esc(p.id)}" ${act ? "checked" : ""} /><span class="slider"></span></label>
      <span class="${act ? "txt-on" : "txt-off"}">${act ? "Activo" : "Inactivo"}</span></span></td>
    <td class="acciones">
      <button class="btn btn-sm" data-edit="${esc(p.id)}">Editar</button>
      <button class="btn btn-sm btn-danger" data-del="${esc(p.id)}">Eliminar</button>
    </td></tr>`;
}

async function cambiarActivo(id, activo) {
  if (id === state.currentUser.uid) {
    toast("No puedes desactivar tu propia cuenta");
    return rerender();
  }
  try {
    await updateDoc(doc(db, "usuarios", id), { activo, actualizadoEn: serverTimestamp() });
    toast(activo ? "Cuenta activada" : "Cuenta desactivada");
  } catch (ex) {
    console.error(ex);
    toast("No se pudo cambiar (revisa permisos)");
    rerender();
  }
}

async function eliminar(p) {
  if (!p) return;
  if (p.id === state.currentUser.uid) return toast("No puedes eliminar tu propia cuenta");
  const ok = await confirmar({
    titulo: `¿Eliminar a ${p.nombre || "esta persona"}?`,
    texto: "Se borra su perfil y pierde el acceso.",
  });
  if (!ok) return;
  try {
    await deleteDoc(doc(db, "usuarios", p.id));
    toast("Personal eliminado");
  } catch (ex) {
    console.error(ex);
    toast("No se pudo eliminar (revisa permisos)");
  }
}

export function vistaPersonal() {
  const f = { q: "", rol: "" };

  const render = () => {
    $("#filters").innerHTML = filtrosHTML(f);
    document.querySelectorAll("#filters select").forEach((s) => (s.onchange = () => { f[s.dataset.f] = s.value; render(); }));

    const rows = filtrar(f);
    $("#tbody").innerHTML = rows.length
      ? rows.map(filaHTML).join("")
      : `<tr><td colspan="7" class="empty">Sin personal registrado</td></tr>`;
    $("#count").textContent = `Mostrando ${rows.length} personas`;

    document.querySelectorAll("#tbody input[type=checkbox]").forEach((cb) => (cb.onchange = () => cambiarActivo(cb.dataset.id, cb.checked)));
    document.querySelectorAll("#tbody [data-edit]").forEach((b) => (b.onclick = () => modalPersonal(cache.personal.find((p) => p.id === b.dataset.edit))));
    document.querySelectorAll("#tbody [data-del]").forEach((b) => (b.onclick = () => eliminar(cache.personal.find((p) => p.id === b.dataset.del))));
  };
  rerender = render;

  $("#q").oninput = (e) => { f.q = e.target.value; render(); };
  $("#btn-add").onclick = () => modalPersonal();
  render();
  listen("personal", query(collection(db, "usuarios"), where("rol", "in", Object.keys(ROLES_PERSONAL))), render);
}

/* ---------- Alta / edición ---------- */
function mostrarCredenciales(correo, password) {
  openModal(`
    <div class="modal-ico">✓</div>
    <h3>Cuenta creada</h3>
    <p class="sub">Entrega estos datos a la persona. La contraseña no se vuelve a mostrar.</p>
    <div class="cred">
      <div><small>Usuario</small><b>${esc(correo)}</b></div>
      <div><small>Contraseña temporal</small><b class="mono">${esc(password)}</b></div>
    </div>
    <div class="modal-actions">
      <button class="btn" id="copiar">Copiar</button>
      <button class="btn btn-primary" data-close>Listo</button>
    </div>`, "small");
  $("#copiar").onclick = async () => {
    try {
      await navigator.clipboard.writeText(`Usuario: ${correo}\nContraseña: ${password}`);
      toast("Copiado");
    } catch { toast("No se pudo copiar"); }
  };
}

export function modalPersonal(p = null) {
  const edit = !!p;
  const rolActual = p?.rol || "profesor";
  const gruposTxt = (p?.grupos || []).map(grupoCorto).join(", ");
  // Si tenía una materia que ya no está en el catálogo, se conserva como opción
  const actuales = p?.materias || [];
  const opcionesMaterias = [...MATERIAS, ...actuales.filter((m) => !MATERIAS.includes(m))];

  openModal(`
    <h3>${edit ? "Editar" : "Agregar"} personal</h3>
    <p class="sub">${edit ? "El usuario no se puede cambiar." : "Se crea su cuenta de acceso y su perfil en la base de datos."}</p>
    <form id="f-pers">
      <div class="form-grid">
        <div class="field full"><label>Nombre completo *</label><input name="nombre" required value="${esc(p?.nombre)}" /></div>
        <div class="field full"><label>${edit ? "Correo de acceso" : "Usuario *"}</label>
          <input name="usuario" required value="${esc(edit ? p.correo : "")}" ${edit ? "readonly" : ""} placeholder="maria.lopez" autocomplete="off" /></div>
        <div class="field"><label>Rol *</label><select name="rol">${Object.entries(ROLES_PERSONAL)
          .map(([id, label]) => `<option value="${id}" ${id === rolActual ? "selected" : ""}>${label}</option>`).join("")}</select></div>
        <div class="field"><label>Teléfono</label><input name="telefono" type="tel" value="${esc(p?.telefono)}" /></div>
        <div class="field full" id="f-grupos" ${rolActual === "profesor" ? "" : "hidden"}>
          <label>Grupos que imparte</label>
          <input name="grupos" value="${esc(gruposTxt)}" placeholder="101, 102, 151" />
          <small class="hint">Separados por coma. Se guardan con el periodo ${esc(state.periodo)}.</small></div>
        <div class="field full" id="f-materias" ${rolActual === "profesor" ? "" : "hidden"}>
          <label>Materias que imparte *</label>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:4px 14px;max-height:170px;overflow:auto;padding:8px 10px;border:1px solid #e6dcdc;border-radius:10px">
            ${opcionesMaterias.map((m) => `<label class="check" style="font-size:13px"><input type="checkbox" name="materias" value="${esc(m)}" ${actuales.includes(m) ? "checked" : ""} /> ${esc(m)}</label>`).join("")}
          </div>
          <small class="hint">Marca todas las que da. Con esto se elige al profesor al armar los horarios.</small></div>
        ${edit ? "" : `<div class="field full"><label>Contraseña temporal *</label>
          <input name="password" required minlength="8" value="${passwordTemporal()}" autocomplete="off" />
          <small class="hint">Mínimo 8 caracteres. Se muestra una sola vez al guardar.</small></div>`}
      </div>
      ${edit ? `<button type="button" class="linkish" id="reset-pass" style="margin-top:12px">Enviar correo para restablecer contraseña</button>` : ""}
      <p class="error" id="f-err" hidden></p>
      <div class="modal-actions">
        <button type="button" class="btn" data-close>Cancelar</button>
        <button class="btn btn-primary" id="f-guardar">Guardar</button>
      </div>
    </form>`);

  const mostrarError = (msg) => { $("#f-err").textContent = msg; $("#f-err").hidden = false; };
  const btn = $("#f-guardar");
  const listo = () => { btn.disabled = false; btn.textContent = "Guardar"; };

  $("#f-pers [name=rol]").addEventListener("change", (e) => {
    $("#f-grupos").hidden = e.target.value !== "profesor";
    $("#f-materias").hidden = e.target.value !== "profesor";
  });

  if (edit) {
    $("#reset-pass").onclick = async () => {
      try { await sendPasswordResetEmail(auth, p.correo); toast("Correo de restablecimiento enviado"); }
      catch { toast("No se pudo enviar el correo"); }
    };
  }

  $("#f-pers").onsubmit = async (e) => {
    e.preventDefault();
    $("#f-err").hidden = true;
    const d = Object.fromEntries(new FormData(e.target));
    const nombre = d.nombre.trim();
    const telefono = (d.telefono || "").trim();
    const nombresGrupo = d.rol === "profesor" ? parseGrupos(d.grupos) : [];
    if (nombresGrupo.some((g) => g.includes("/"))) return mostrarError("Los grupos no pueden contener '/'");
    const grupos = nombresGrupo.map(grupoIdDe);
    const materias = d.rol === "profesor" ? new FormData(e.target).getAll("materias") : [];
    if (d.rol === "profesor" && !materias.length) return mostrarError("Marca al menos una materia que imparte el profesor");

    btn.disabled = true;
    btn.textContent = "Guardando…";

    /* ----- Edición ----- */
    if (edit) {
      if (p.id === state.currentUser.uid && d.rol !== p.rol) { listo(); return mostrarError("No puedes cambiar tu propio rol"); }
      try {
        await updateDoc(doc(db, "usuarios", p.id), {
          nombre, telefono, rol: d.rol,
          grupos: d.rol === "profesor" ? grupos : deleteField(),
          materias: d.rol === "profesor" ? materias : deleteField(),
          actualizadoEn: serverTimestamp(),
        });
      } catch (ex) {
        console.error(ex);
        listo();
        return mostrarError("No se pudo guardar (revisa permisos)");
      }
      closeModal();
      return toast("Personal actualizado");
    }

    /* ----- Alta ----- */
    const usuario = d.usuario.trim();
    if (!/^[\w.\-]+(@[\w.\-]+)?$/.test(usuario)) { listo(); return mostrarError("El usuario solo puede llevar letras, números, punto, guion o guion bajo"); }
    if (d.password.length < 8) { listo(); return mostrarError("La contraseña debe tener al menos 8 caracteres"); }

    const correo = usuarioACorreo(usuario);
    const sec = authSecundaria();
    let uid;
    try {
      uid = (await createUserWithEmailAndPassword(sec, correo, d.password)).user.uid;
    } catch (ex) {
      console.error(ex);
      listo();
      return mostrarError(ERRORES_AUTH[ex.code] || `No se pudo crear la cuenta (${ex.code})`);
    }

    const vence = new Date();
    vence.setDate(vence.getDate() + (state.config?.diasVenceContrasena ?? 90));
    const perfil = {
      activo: true,
      correo,
      nombre,
      rol: d.rol,
      usuario: correo.split("@")[0],
      telefono,
      debeCambiarContrasena: true,
      contrasenaVence: Timestamp.fromDate(vence),
      creadoEn: serverTimestamp(),
      actualizadoEn: serverTimestamp(),
    };
    if (d.rol === "profesor") { perfil.grupos = grupos; perfil.materias = materias; }

    try {
      await setDoc(doc(db, "usuarios", uid), perfil);
    } catch (ex) {
      console.error(ex);
      await signOut(sec);
      listo();
      return mostrarError("La cuenta se creó pero no se pudo guardar su perfil (revisa permisos).");
    }
    await signOut(sec);
    mostrarCredenciales(correo, d.password);
  };
}