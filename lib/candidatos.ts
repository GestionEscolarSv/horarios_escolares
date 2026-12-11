import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { centros, docentes, planta2026, reservas } from "@/lib/db/schema";
import type { Vacante } from "@/lib/engine/types";
import type { Area, Asignatura, RulesData } from "@/lib/rules/default";
import { afinidad } from "@/lib/rules/helpers";

export interface Candidato {
  clave: string; // no expone DUI
  nombre: string;
  centro: string;
  centroNombre: string;
  turnoLibre: "matutino" | "vespertino";
  areas: string[];
  horasLibres: number;
  afinidad: number;
  texto: string;
}

const ASIG_AREA: Partial<Record<Area, Asignatura>> = { LEN: "LEN", MAT: "MAT", CIE: "CIE", SOC: "SOC", ART: "ART", ING: "ING", EF: "EF" };
const NOMBRE_AREA: Record<string, string> = { LEN: "Lenguaje", MAT: "Matemática", CIE: "Ciencias", SOC: "Sociales", ART: "Artística", ING: "Inglés", EF: "Ed. Física", INF: "Informática", ESP: "Ed. Especial", PV: "Proyecto de Vida", OTRA: "otras" };

/**
 * HU-09 / 3.6 paso 2: docentes de otro CE del mismo distrito, con la jornada contraria libre y área compatible.
 * Solo informativo: no se reservan horas.
 */
export async function candidatosPara(centro: string, distrito: string, v: Vacante, rd: RulesData, limite = 30): Promise<Candidato[]> {
  const otros = await db.select({ codigo: centros.codigo, nombre: centros.nombre }).from(centros).where(and(eq(centros.distrito, distrito), ne(centros.codigo, centro)));
  if (!otros.length) return [];
  const nombreCE = new Map(otros.map((c) => [c.codigo, c.nombre]));
  const filas = await db.select({ docenteId: planta2026.docenteId, centro: planta2026.centro, turno: planta2026.turno, grado: planta2026.grado })
    .from(planta2026).where(inArray(planta2026.centro, otros.map((c) => c.codigo)));
  if (!filas.length) return [];
  const ids = [...new Set(filas.map((f) => f.docenteId))];

  // Jornadas que cada docente ya ocupa: por su turno 2026 en cualquier CE y por reservas 2027
  const todas = await db.select({ docenteId: planta2026.docenteId, turno: planta2026.turno, grado: planta2026.grado }).from(planta2026).where(inArray(planta2026.docenteId, ids));
  const ocupaJ = new Map<string, Set<string>>();
  for (const f of todas) {
    const j = f.grado >= 10 || f.turno === "MATUTINO" ? "M" : "V";
    (ocupaJ.get(f.docenteId) ?? ocupaJ.set(f.docenteId, new Set()).get(f.docenteId)!).add(j);
  }
  const res = await db.select({ docenteId: reservas.docenteId, n: sql<number>`count(*)::int` }).from(reservas)
    .where(and(inArray(reservas.docenteId, ids), eq(reservas.jornada, v.jornada))).groupBy(reservas.docenteId);
  const horasEnJ = new Map(res.map((r) => [r.docenteId, Number(r.n)]));
  const info = new Map((await db.select().from(docentes).where(inArray(docentes.id, ids))).map((d) => [d.id, d]));

  const gu = v.nombre.includes("Grado único") || v.nombre.includes("multigrado");
  const out: Candidato[] = [];
  for (const id of ids) {
    const d = info.get(id);
    if (!d) continue;
    if (ocupaJ.get(id)?.has(v.jornada) || (horasEnJ.get(id) ?? 0) > 0) continue; // turno no libre
    const areas = d.areas2026 as Area[];
    const af = gu
      ? (areas.some((a) => ["LEN", "MAT", "CIE", "SOC", "ART"].includes(a)) ? 8 : 0)
      : afinidad(areas, ASIG_AREA[v.area] ?? "EF", rd);
    if (af <= 0) continue;
    const origen = filas.find((f) => f.docenteId === id)!.centro;
    const turnoLibre = v.jornada === "M" ? "matutino" : "vespertino";
    const dio = areas.map((a) => NOMBRE_AREA[a] ?? a).join(", ");
    out.push({
      clave: id.startsWith("dui:") ? id.slice(4, 12) : id,
      nombre: d.nombre, centro: origen, centroNombre: nombreCE.get(origen) ?? "", turnoLibre, areas, horasLibres: rd.limites.horasPorJornada - (horasEnJ.get(id) ?? 0), afinidad: af,
      texto: `Docente de otro centro escolar: CE ${origen} · ${nombreCE.get(origen) ?? ""}, turno ${turnoLibre} libre, dio ${dio} en 2026`,
    });
  }
  return out.sort((a, b) => b.afinidad - a.afinidad || a.nombre.localeCompare(b.nombre)).slice(0, limite);
}
