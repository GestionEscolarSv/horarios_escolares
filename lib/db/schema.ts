import {
  pgTable, uuid, text, smallint, integer, boolean, real, jsonb, timestamp,
  primaryKey, unique, bigserial, serial, index,
} from "drizzle-orm/pg-core";

export const ROLES = ["tecnico", "coordinacion", "rrhh", "admin", "lectura"] as const;
export type Rol = (typeof ROLES)[number];

export const ESTADOS_CE = ["sin_archivo", "procesando", "borrador", "lista"] as const;
export type EstadoCE = (typeof ESTADOS_CE)[number];

export const TIPOS_CE = ["CENTRO ESCOLAR", "COMPLEJO", "INSTITUTO"] as const;

/* ───────────── Usuarios ───────────── */
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(), // @edu.gob.sv
  name: text("name").notNull(),
  nombreCorto: text("nombre_corto"),
  cargo: text("cargo"), // CGE | SGE | TGE | TF | TSDP
  movimiento: text("movimiento"), // COORDINADOR, SUPERVISOR, TGE-G1...
  supervisor: text("supervisor"),
  modalidad: text("modalidad"),
  role: text("role", { enum: ROLES }).notNull().default("lectura"),
  activo: boolean("activo").notNull().default(true),
  /** Hash scrypt de la contraseña (lib/password.ts). Null = no puede entrar con usuario y contraseña. */
  passwordHash: text("password_hash"),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

/* ───────────── Catálogo de centros ───────────── */
export const centros = pgTable("centros", {
  codigo: text("codigo").primaryKey(), // '11543'
  nombre: text("nombre").notNull(),
  grupo: text("grupo"), // B1..B16
  zona: text("zona"),
  departamento: text("departamento"),
  municipio: text("municipio"),
  distrito: text("distrito").notNull(),
  area: text("area"), // Urbana | Rural
  direccion: text("direccion"),
  coordenadas: text("coordenadas"),
  turno: text("turno"), // MATUTINO | VESPERTINO | MATUTINO / VESPERTINO | JORNADA COMPLETA
  secciones: integer("secciones"),
  docentesNum: integer("docentes_num"),
  aulas: integer("aulas"),
  matricula: integer("matricula"),
  aulasIntegradas: text("aulas_integradas"),
  plataforma: text("plataforma"),
  faseOrigen: text("fase_origen"), // valor crudo del maestro (F0..F3)
  fase: smallint("fase").notNull().default(2),
  faseAlerta: boolean("fase_alerta").notNull().default(false),
  tipo: text("tipo", { enum: TIPOS_CE }),
  directorNombre: text("director_nombre"),
  directorCorreo: text("director_correo"),
  tecnicoNombre: text("tecnico_nombre"), // tal como viene en el maestro
  estado: text("estado", { enum: ESTADOS_CE }).notNull().default("sin_archivo"),
  tecnicoId: uuid("tecnico_id").references(() => users.id),
  versionActualId: uuid("version_actual_id"),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (t) => [index("centros_distrito_idx").on(t.distrito), index("centros_tecnico_idx").on(t.tecnicoId)]);

/* ───────────── Docentes y planta 2026 ───────────── */
export const docentes = pgTable("docentes", {
  id: text("id").primaryKey(), // correo o 'dui:<hash>'
  nombre: text("nombre").notNull(),
  nip: text("nip"),
  areas2026: text("areas_2026").array().notNull(),
  titular2026: boolean("titular_2026").notNull().default(false),
});

export const docenteCentro = pgTable("docente_centro", {
  docenteId: text("docente_id").notNull().references(() => docentes.id),
  centro: text("centro").notNull().references(() => centros.codigo),
  turno2026: text("turno_2026").notNull(),
  share: real("share").notNull(),
  directivo: boolean("directivo").notNull().default(false),
}, (t) => [primaryKey({ columns: [t.docenteId, t.centro, t.turno2026] }), index("dc_centro_idx").on(t.centro)]);

/** Filas normalizadas del archivo de cada CE (historial 2026). */
export const planta2026 = pgTable("planta_2026", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  uploadId: uuid("upload_id").notNull(),
  centro: text("centro").notNull(),
  docenteId: text("docente_id").notNull(),
  turno: text("turno").notNull(),
  grado: smallint("grado").notNull(),
  opcion: text("opcion"),
  especializacion: text("especializacion"),
  seccion: text("seccion").notNull(),
  asignatura: text("asignatura").notNull(),
  area: text("area").notNull(),
}, (t) => [index("planta_centro_idx").on(t.centro), index("planta_docente_idx").on(t.docenteId)]);

/* ───────────── Cargas y trabajos ───────────── */
export const uploads = pgTable("uploads", {
  id: uuid("id").primaryKey().defaultRandom(),
  centro: text("centro").notNull(),
  nombreArchivo: text("nombre_archivo"),
  blobUrl: text("blob_url").notNull(),
  original: text("original"), // base64 del archivo para auditoría (si no hay blob storage)
  filas: integer("filas"),
  errores: jsonb("errores"),
  extras: jsonb("extras"), // aulas integradas y directivos leídos del libro
  userId: uuid("user_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const jobs = pgTable("jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  centro: text("centro").notNull(),
  uploadId: uuid("upload_id"),
  estado: text("estado").notNull(), // queued|running|done|error
  progreso: smallint("progreso").default(0),
  error: text("error"),
  rulesVersion: integer("rules_version").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
});

export const versiones = pgTable("versiones", {
  id: uuid("id").primaryKey().defaultRandom(),
  centro: text("centro").notNull(),
  numero: integer("numero").notNull(),
  estado: text("estado").notNull(), // borrador|lista
  rulesVersion: integer("rules_version").notNull(),
  datos: jsonb("datos").notNull(),
  indicadores: jsonb("indicadores").notNull(),
  autorId: uuid("autor_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, (t) => [unique().on(t.centro, t.numero), index("versiones_centro_idx").on(t.centro, t.numero)]);

/** Ocupación global de cada docente. La PK garantiza que nadie esté en dos lugares a la vez. */
export const reservas = pgTable("reservas_docente", {
  docenteId: text("docente_id").notNull(),
  jornada: text("jornada").notNull(), // M | V
  dia: smallint("dia").notNull(),
  bloque: smallint("bloque").notNull(),
  centro: text("centro").notNull(),
  seccionId: text("seccion_id").notNull(),
  asignatura: text("asignatura").notNull(),
  userId: uuid("user_id").notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (t) => [primaryKey({ columns: [t.docenteId, t.jornada, t.dia, t.bloque] }), index("reservas_centro_idx").on(t.centro)]);

export const ceLocks = pgTable("ce_locks", {
  centro: text("centro").primaryKey(),
  userId: uuid("user_id").notNull(),
  token: uuid("token").notNull(),
  acquiredAt: timestamp("acquired_at").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
});

export const vacantes = pgTable("vacantes", {
  id: uuid("id").primaryKey().defaultRandom(),
  versionId: uuid("version_id").notNull(),
  centro: text("centro").notNull(),
  jornada: text("jornada").notNull(),
  area: text("area").notNull(),
  horas: smallint("horas").notNull(),
  tareas: jsonb("tareas").notNull(),
  origen: text("origen", { enum: ["equipo", "sugerida"] }).notNull(),
});

export const candidatos = pgTable("candidatos", {
  id: uuid("id").primaryKey().defaultRandom(),
  vacanteId: uuid("vacante_id").notNull(),
  docenteId: text("docente_id").notNull(),
  centroOrigen: text("centro_origen").notNull(),
  turnoLibre: text("turno_libre").notNull(),
  afinidad: smallint("afinidad").notNull(),
});

export const bitacora = pgTable("bitacora", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  centro: text("centro").notNull(),
  userId: uuid("user_id").notNull(),
  accion: text("accion").notNull(),
  antes: jsonb("antes"),
  despues: jsonb("despues"),
  createdAt: timestamp("created_at").defaultNow(),
}, (t) => [index("bitacora_centro_idx").on(t.centro, t.createdAt)]);

export const rules = pgTable("rules", {
  version: serial("version").primaryKey(),
  data: jsonb("data").notNull(),
  autorId: uuid("autor_id"),
  createdAt: timestamp("created_at").defaultNow(),
  activa: boolean("activa").notNull(),
});

export type User = typeof users.$inferSelect;
export type Centro = typeof centros.$inferSelect;
