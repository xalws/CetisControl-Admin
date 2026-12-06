import { db } from "../firebase.js";
import { doc, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, esc, norm, toast } from "../utils.js";
import { TURNOS } from "../constants.js";
import { openModal, closeModal } from "../modal.js";
import { cache, grupoIdDe } from "../state.js";
import { crearCuentaAlumno } from "../alumnoCuenta.js";
import { nuevaVigencia } from "../vigencia.js";
import { generarCodigo } from "../vinculo.js";

const COLUMNAS = ["matricula", "nombre", "grupo", "turno", "correo"];

function descargarPlantilla() {
  const ws = XLSX.utils.aoa_to_sheet([
    COLUMNAS,
    ["00000000000001", "Ana Torres Vega", "102", "Matutino", ""],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Alumnos");
  XLSX.writeFile(wb, "plantilla_alumnos.xlsx");
}

function validarFilas(raw) {
  const vistos = new Set();
  const existentes = new Set(cache.alumnos.map((a) => a.id));
  return raw.map((r, i) => {
    const o = {};
    Object.keys(r).forEach((k) => (o[norm(k).trim()] = String(r[k]).trim()));
    const fila = { n: i + 2, matricula: o.matricula, nombre: o.nombre, grupo: o.grupo, turno: o.turno, correo: o.correo || "" };
    const t = TURNOS.find((x) => norm(x) === norm(fila.turno));
    if (t) fila.turno = t;
    const errs = [];
    if (!fila.matricula) errs.push("falta matrícula");
    if (!fila.nombre) errs.push("falta nombre");
    if (!fila.grupo) errs.push("falta grupo");
    if (!t) errs.push("turno inválido");
    if (fila.matricula && vistos.has(fila.matricula)) errs.push("matrícula repetida");
    if (fila.matricula.includes("/")) errs.push("matrícula con '/'");

    fila.nuevo = !existentes.has(fila.matricula);
    if (fila.nuevo && fila.matricula && fila.matricula.length < 6) errs.push("matrícula de menos de 6 caracteres");
    vistos.add(fila.matricula);
    fila.errs = errs;
    return fila;
  });
}

function previewHTML(filas, nValidos, nMalos) {
  const nuevos = filas.filter((f) => !f.errs.length && f.nuevo).length;
  return `
    <p class="summary"><span class="ok">${nValidos} válidos</span> · <span class="ko">${nMalos} con error</span></p>
    <p class="sub">${nuevos} alumnos nuevos: se creará su cuenta (usuario y contraseña inicial = matrícula). Tarda cerca de 1 segundo por alumno.
      Los ${nValidos - nuevos} que ya existían solo se actualizan.</p>
    <div class="preview"><table>
      <thead><tr><th>Fila</th><th>Matrícula</th><th>Nombre</th><th>Grupo</th><th>Turno</th><th></th></tr></thead>
      <tbody>${filas.slice(0, 200).map((f) => `<tr class="${f.errs.length ? "bad" : ""}">
        <td>${f.n}</td><td>${esc(f.matricula)}</td><td>${esc(f.nombre)}</td><td>${esc(f.grupo)}</td><td>${esc(f.turno)}</td>
        <td>${esc(f.errs.join(", "))}</td></tr>`).join("")}</tbody></table></div>`;
}

async function guardarAlumnos(validos, progreso) {
  const existentes = new Set(cache.alumnos.map((a) => a.id));
  const nuevos = validos.filter((a) => !existentes.has(a.matricula));
  const viejos = validos.filter((a) => existentes.has(a.matricula));
  const res = { cuentas: 0, actualizados: viejos.length, avisos: [], fallidos: [], detenido: false };
  const listos = []; 

  for (let i = 0; i < nuevos.length; i++) {
    const a = nuevos[i];
    progreso(`Creando cuentas… ${i + 1} de ${nuevos.length}`);
    const c = await crearCuentaAlumno({ matricula: a.matricula, nombre: a.nombre, correo: a.correo });
    if (c.ok) { res.cuentas++; listos.push({ a, correo: c.correo }); }
    else if (c.existe) { listos.push({ a, correo: c.correo }); res.avisos.push(`${a.matricula}: ${c.error}`); }
    else {
      res.fallidos.push(`${a.matricula} ${a.nombre}: ${c.error}`);
      if (c.code === "auth/too-many-requests") { res.detenido = true; break; }
    }
  }

  progreso("Guardando alumnos…");
  const ops = [
    ...listos.map(({ a, correo }) => ({ a, correo, nuevo: true })),
    ...viejos.map((a) => ({ a, nuevo: false })),
  ];
  for (let i = 0; i < ops.length; i += 200) { 
    const batch = writeBatch(db);
    ops.slice(i, i + 200).forEach(({ a, correo, nuevo }) => {
      const { n, errs, nuevo: _n, ...datos } = a;
      datos.noControl = a.matricula;
      datos.grupoId = grupoIdDe(a.grupo);
      datos.actualizadoEn = serverTimestamp();
      const ref = doc(db, "alumnos", a.matricula);
      if (nuevo) {
        batch.set(ref, {
          ...datos, correo, 
          pagado: true, ...nuevaVigencia(),
          estatus: "Sin incidencias", ubicacion: "Fuera", creado: serverTimestamp(),
        });
        batch.set(doc(db, "alumnos", a.matricula, "privado", "vinculo"), { codigo: generarCodigo(), actualizadoEn: serverTimestamp() });
      } else {
        if (!datos.correo) delete datos.correo; 
        batch.set(ref, datos, { merge: true });
      }
    });
    await batch.commit();
  }
  return res;
}

function resumenHTML(res) {
  const lista = (t, arr) => arr.length ? `<p class="sub"><b>${t}</b></p><ul style="margin:0 0 8px 18px;font-size:13px">${arr.slice(0, 15).map((x) => `<li>${esc(x)}</li>`).join("")}${arr.length > 15 ? `<li>…y ${arr.length - 15} más</li>` : ""}</ul>` : "";
  openModal(`
    <div class="modal-ico">${res.fallidos.length ? "!" : "✓"}</div>
    <h3>Importación terminada</h3>
    <p class="sub">${res.cuentas} cuentas creadas (usuario y contraseña inicial = matrícula) · ${res.actualizados} alumnos actualizados.
      Cada alumno nuevo ya tiene su código de vinculación: míralo al abrir su ficha (Editar).</p>
    ${res.detenido ? `<p class="error">Firebase pidió esperar y se detuvo. Vuelve a importar el mismo archivo en unos minutos: los que ya se crearon no se duplican.</p>` : ""}
    ${lista("No se pudieron crear", res.fallidos)}
    ${lista("Avisos", res.avisos)}
    <div class="modal-actions"><button class="btn btn-primary" data-close>Listo</button></div>`, "small");
}

export function modalImportarAlumnos() {
  let validos = [];
  openModal(`
    <h3>Importar alumnos desde Excel</h3>
    <p class="sub">Columnas: <b>${COLUMNAS.join(", ")}</b>. Obligatorias: matricula, nombre, grupo, turno (correo es opcional).
      <button type="button" class="linkish" id="plantilla">Descargar plantilla</button></p>
    <div class="drop">Selecciona un archivo .xlsx o .csv<br /><input type="file" id="file" accept=".xlsx,.xls,.csv" /></div>
    <div id="preview"></div>
    <div class="modal-actions">
      <button class="btn" data-close>Cancelar</button>
      <button class="btn btn-primary" id="do-import" disabled>Importar</button>
    </div>`);
  $("#plantilla").onclick = descargarPlantilla;

  $("#file").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const wb = XLSX.read(await file.arrayBuffer());
    const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "", raw: false });

    const filas = validarFilas(raw);
    validos = filas.filter((f) => !f.errs.length);
    const malos = filas.filter((f) => f.errs.length);
    $("#preview").innerHTML = previewHTML(filas, validos.length, malos.length);
    $("#do-import").disabled = !validos.length;
  };

  $("#do-import").onclick = async () => {
    const btn = $("#do-import");
    btn.disabled = true;
    try {
      const res = await guardarAlumnos(validos, (t) => (btn.textContent = t));
      closeModal();
      resumenHTML(res);
    } catch (ex) {
      console.error(ex);
      btn.disabled = false; btn.textContent = "Importar";
      toast("Error al importar (revisa permisos)");
    }
  };
}