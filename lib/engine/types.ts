import type { Area, Asignatura, Tipologia } from "@/lib/rules/default";

export type Jornada = "M" | "V";

export interface Seccion {
  id: string; // CE|TURNO|GRADO|OPCION|ESPECIALIZACION|SECCION
  grado: number;
  opcion: string;
  especializacion: string;
  letra: string;
  turno2026: "MATUTINO" | "VESPERTINO";
  jornada: Jornada;
  tipologia: Tipologia;
  titular: boolean; // grado único o aula multigrado
  aula: string | null; // id de aula integrada (multigrado)
  label: string;
}

export interface Tarea {
  id: string; // seccionId#ASIG
  seccionId: string;
  asignatura: Asignatura;
  horas: number;
  docenteId: string | null;
  fijado: boolean;
}

export interface Celda {
  seccionId: string;
  dia: number; // 0-4
  bloque: number; // 1-5
  tareaId: string;
  fijado: boolean;
}

export interface DocenteCE {
  id: string;
  nombre: string;
  nip: string | null;
  areas: Area[];
  areasCount: Partial<Record<Area, number>>;
  titular2026: boolean;
  turnos: ("MATUTINO" | "VESPERTINO")[]; // turnos 2026 en este CE
  share: number; // proporción de su carga en este CE
  directivo: boolean;
  /** Secciones donde dio clase en 2026 (para continuidad): seccionId → áreas */
  continuidad: Record<string, Area[]>;
  /** Horas ya ocupadas en otros CE por jornada */
  horasExternas: Record<Jornada, number>;
}

/** Bloque ocupado por un docente en otro CE (gris, no editable). */
export interface ReservaExterna {
  docenteId: string;
  jornada: Jornada;
  dia: number;
  bloque: number;
  centro: string;
  seccionId: string;
  asignatura: string;
  usuario?: string | null;
}

export interface Vacante {
  id: string;
  nombre: string; // "Vacante propuesta · Lenguaje 1"
  area: Area;
  jornada: Jornada;
  tareaIds: string[];
  horas: number;
  origen: "equipo" | "sugerida";
}

export interface Alerta { tipo: string; mensaje: string; ref?: string }

export interface DatosVersion {
  centro: { codigo: string; nombre: string; fase: number; tipo: string; grupo: string | null; distrito: string };
  secciones: Seccion[];
  tareas: Tarea[];
  plan: Celda[];
  docentes: DocenteCE[];
  externos: ReservaExterna[];
  vacantes: Vacante[];
  alertas: Alerta[];
}

export interface Indicadores {
  secciones: number;
  horas: number;
  horasPendientes: number;
  cobertura: number; // %
  plazas: number; // reorganizando (meta)
  plazasSinReorganizar: number;
  choques: number;
  obligacionesIncumplidas: number;
  violacionesDuras: number;
}
