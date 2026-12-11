import type { RulesData, Area, Asignatura } from "./default";
import { norm } from "@/lib/text";

export function areaDe(asignatura: string, rd: RulesData): Area {
  const n = norm(asignatura);
  if (rd.areaMap[n]) return rd.areaMap[n];
  for (const [k, v] of Object.entries(rd.areaMap)) if (n.startsWith(k)) return v;
  if (n.includes("LENGUA") || n.includes("LECTO")) return "LEN";
  if (n.includes("MATEM")) return "MAT";
  if (n.includes("CIENCIA") || (n.includes("FISICA") && !n.includes("EDUCACION"))) return "CIE";
  if (n.includes("SOCIAL") || n.includes("MORAL")) return "SOC";
  if (n.includes("ARTIST") || n.includes("ARTE")) return "ART";
  if (n.includes("FISICA")) return "EF";
  if (n.includes("INGLES")) return "ING";
  if (n.includes("INFORMAT") || n.includes("COMPUT")) return "INF";
  return "OTRA";
}

/** Peso de afinidad de un docente para una asignatura 2027 (0 = prohibida). */
export function afinidad(areas: readonly Area[], asig: Asignatura, rd: RulesData): number {
  const pesos = rd.matriz[asig]?.pesos ?? {};
  let best = 0;
  for (const a of areas) best = Math.max(best, pesos[a] ?? 0);
  // "cualquier otra": aplica si el docente tiene al menos un área no listada explícitamente
  if (pesos["*"] && areas.some((a) => pesos[a] === undefined)) best = Math.max(best, pesos["*"]);
  return best;
}

export function nombreAsignatura(asig: Asignatura, fase: number, rd: RulesData) {
  const n = rd.nombresAsignatura[asig];
  return fase === 3 ? n.fase3 : n.fase2;
}

export function maxPorDia(horas: number, rd: RulesData) {
  return Math.ceil(horas / rd.limites.maxPorDiaFactor);
}

export function esDoble(asig: Asignatura, tipologia: string, rd: RulesData) {
  return rd.bloquesDobles.asignaturas.includes(asig) && (rd.bloquesDobles.tipologias as string[]).includes(tipologia);
}

/** Área de una vacante a partir de la asignatura (las flexibles no generan plaza propia). */
export const AREA_VACANTE: Partial<Record<Asignatura, Area>> = { LEN: "LEN", MAT: "MAT", CIE: "CIE", SOC: "SOC", ART: "ART", ING: "ING" };
export const FLEXIBLES: Asignatura[] = ["TEC", "REM_LEN", "REM_MAT", "EF", "EF_ART"];
