/* Constantes compartidas */
export const ESTATUS = ["Sin incidencias", "Castigo", "Falta notificada", "Reporte", "Alta para prácticas", "Pase de salud"];

export const ESTATUS_COLOR = {
  "Sin incidencias": "green", "Alta para prácticas": "green", "Pase de salud": "green",
  "Castigo": "red", "Falta notificada": "amber", "Reporte": "amber",
};

export const TURNOS = ["Matutino", "Vespertino"];

/* Roles que pueden entrar a la web. Deben existir igual en las reglas de Firestore
   (control_escolar tiene permisos completos; enfermeria es de lectura casi total). */
export const ROLES_PERMITIDOS = ["control_escolar", "enfermeria"];

/* Personal que se administra desde la pestaña "Personal" (id del rol -> etiqueta) */
export const ROLES_PERSONAL = {
  profesor: "Profesor",
  prefecto: "Prefecto",
  enfermeria: "Enfermería",
  control_escolar: "Control escolar",
};

/* Qué rol puede abrir cada pestaña (las reglas de Firestore también lo exigen) */
export const RUTAS_ROL = {
  alumnos: ["control_escolar"],
  pagos: ["control_escolar"],
  practicantes: ["control_escolar"],
  horarios: ["control_escolar"],
  registros: ["control_escolar", "enfermeria"],
  salud: ["enfermeria"],
  personal: ["control_escolar"],
  anuncios: ["control_escolar"],
  calendario: ["control_escolar"],
};

/* Motivos para autorizar la salida de un alumno desde Enfermería */
export const MOTIVOS_SALIDA = [
  "Malestar general", "Dolor de cabeza", "Dolor de estómago", "Fiebre", "Lesión o golpe",
  "Cita médica", "Emergencia familiar", "Otro",
];

/* Anuncios */
export const AREAS_ANUNCIO = ["Control escolar", "Dirección", "Enfermería", "Finanzas", "Prefectura"];
export const DESTINATARIOS = [
  { id: "padre", label: "Padres de familia" },
  { id: "alumno", label: "Alumnos" },
];

/* Materias disponibles para armar horarios. Edita esta lista con las materias reales del plantel. */
export const MATERIAS = [
  "Álgebra", "Biología", "Cálculo diferencial", "Cálculo integral", "Ciencias sociales", "Ecología",
  "Educación física", "Estructura socioeconómica de México", "Ética", "Filosofía", "Física I", "Física II",
  "Geometría analítica", "Geometría y trigonometría", "Historia de México", "Informática", "Inglés I",
  "Inglés II", "Inglés III", "Inglés IV", "Lectura y redacción", "Metodología de la investigación",
  "Módulo profesional", "Probabilidad y estadística", "Química I", "Química II", "Tutoría",
].sort((a, b) => a.localeCompare(b, "es"));
