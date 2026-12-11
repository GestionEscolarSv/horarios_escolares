/**
 * Empaquetado de tareas pendientes en plazas de 25 h (2.11, 3.6 paso 1, HU-08). Función pura.
 */
import type { Area, Asignatura, RulesData } from "@/lib/rules/default";
import { AREA_VACANTE, FLEXIBLES, nombreAsignatura } from "@/lib/rules/helpers";
import type { DatosVersion, Tarea, Vacante, Jornada } from "./types";

const NOMBRE_AREA: Partial<Record<Area, string>> = {
  LEN: "Lenguaje", MAT: "Matemática", CIE: "Ciencias", SOC: "Sociales", ART: "Artes", ING: "Inglés", EF: "Ed. Física",
};
/** Área "natural" de una tarea flexible cuando sobra y abre plaza propia. */
const AREA_FLEX: Partial<Record<Asignatura, Area>> = { REM_LEN: "LEN", REM_MAT: "MAT", TEC: "CIE", EF: "EF", EF_ART: "EF", DP: "LEN" };

interface Ctx { d: DatosVersion; rd: RulesData; jornadaDe: Map<string, Jornada>; slots: Map<string, Set<string>>; titular: Set<string> }

function ctx(d: DatosVersion, rd: RulesData): Ctx {
  const jornadaDe = new Map(d.secciones.map((s) => [s.id, s.jornada]));
  const titular = new Set(d.secciones.filter((s) => s.titular).map((s) => s.id));
  const aulaDe = new Map(d.secciones.map((s) => [s.id, s.aula]));
  const slots = new Map<string, Set<string>>();
  for (const c of d.plan) {
    // En multigrado la "hora" del aula es una sola: se usa el id del aula para no contar doble
    const set = slots.get(c.tareaId) ?? slots.set(c.tareaId, new Set()).get(c.tareaId)!;
    set.add(`${c.dia}-${c.bloque}`);
    void aulaDe;
  }
  return { d, rd, jornadaDe, slots, titular };
}

function compatible(area: Area, asig: Asignatura) {
  if (AREA_VACANTE[asig] === area) return true;
  if (FLEXIBLES.includes(asig)) return true;
  if (asig === "DP" && ["LEN", "MAT", "CIE"].includes(area)) return true;
  return false;
}

function cabe(c: Ctx, plaza: { horas: number; ocupados: Set<string> }, t: Tarea) {
  if (plaza.horas + t.horas > c.rd.limites.horasPorJornada) return false;
  for (const s of c.slots.get(t.id) ?? []) if (plaza.ocupados.has(s)) return false;
  return true;
}

function nuevaPlaza(area: Area, jornada: Jornada, n: number, origen: Vacante["origen"], extra?: string): Vacante & { ocupados: Set<string> } {
  const id = origen === "sugerida" ? `sug-${jornada}-${area}-${n}${extra ? `-${extra.replace(/[^A-Za-z0-9]+/g, "")}` : ""}` : `eq-${jornada}-${area}-${n}-${Date.now().toString(36)}`;
  return { id, nombre: `Vacante propuesta · ${extra ?? NOMBRE_AREA[area] ?? area} ${n}`, area, jornada, tareaIds: [], horas: 0, origen, ocupados: new Set() };
}

function meter(c: Ctx, p: Vacante & { ocupados: Set<string> }, t: Tarea) {
  p.tareaIds.push(t.id);
  p.horas += t.horas;
  for (const s of c.slots.get(t.id) ?? []) p.ocupados.add(s);
}

/** Tareas pendientes que aún no están en ninguna vacante de equipo. */
export function tareasLibres(d: DatosVersion) {
  const enEquipo = new Set(d.vacantes.filter((v) => v.origen === "equipo").flatMap((v) => v.tareaIds));
  return d.tareas.filter((t) => !t.docenteId && !enEquipo.has(t.id));
}

/** Recalcula las "Vacantes sugeridas" con las tareas pendientes que no están en vacantes de equipo. */
export function sugerirVacantes(d: DatosVersion, rd: RulesData): Vacante[] {
  const c = ctx(d, rd);
  const libres = tareasLibres(d);
  const out: (Vacante & { ocupados: Set<string> })[] = [];
  const contador = new Map<string, number>();
  const sig = (j: string, a: string) => { const k = `${j}${a}`; const n = (contador.get(k) ?? 0) + 1; contador.set(k, n); return n; };

  for (const j of ["M", "V"] as Jornada[]) {
    const tj = libres.filter((t) => c.jornadaDe.get(t.seccionId) === j);
    // 1. Secciones de grado único sin titular: plaza completa de 25 h
    const secTit = new Set(tj.filter((t) => c.titular.has(t.seccionId)).map((t) => t.seccionId));
    for (const sid of secTit) {
      const sec = d.secciones.find((s) => s.id === sid)!;
      // multigrado: una sola plaza por aula
      if (sec.aula && out.some((p) => p.nombre.includes(sec.aula!))) {
        const p = out.find((x) => x.nombre.includes(sec.aula!))!;
        for (const t of tj.filter((x) => x.seccionId === sid)) p.tareaIds.push(t.id);
        continue;
      }
      const p = nuevaPlaza("LEN", j, sig(j, "GU"), "sugerida", sec.aula ? `Aula multigrado ${sec.aula} ·` : `Grado único ${sec.label} ·`);
      for (const t of tj.filter((x) => x.seccionId === sid)) { p.tareaIds.push(t.id); p.horas += t.horas; }
      p.horas = Math.min(p.horas, rd.limites.horasSeccion);
      out.push(p);
    }
    const resto = tj.filter((t) => !c.titular.has(t.seccionId));
    // 2. Una plaza por área, primero las tareas del área (más horas primero)
    const usadas = new Set<string>();
    for (const area of ["LEN", "MAT", "CIE", "SOC", "ART", "ING"] as Area[]) {
      const plazas: typeof out = [];
      for (const t of resto.filter((x) => AREA_VACANTE[x.asignatura] === area).sort((a, b) => b.horas - a.horas)) {
        let p = plazas.find((x) => cabe(c, x, t));
        if (!p) { p = nuevaPlaza(area, j, sig(j, area), "sugerida"); plazas.push(p); }
        meter(c, p, t);
        usadas.add(t.id);
      }
      out.push(...plazas);
    }
    // 3. Relleno: DP en LEN/MAT/CIE y flexibles en cualquiera
    const relleno = resto.filter((t) => !usadas.has(t.id)).sort((a, b) => b.horas - a.horas);
    for (const t of relleno) {
      const p = out.find((x) => x.jornada === j && !x.nombre.includes("Grado único") && !x.nombre.includes("multigrado") && compatible(x.area, t.asignatura) && cabe(c, x, t));
      if (p) { meter(c, p, t); usadas.add(t.id); }
    }
    // 4. Lo que sobra abre plaza por su área natural
    for (const t of relleno.filter((x) => !usadas.has(x.id))) {
      const area = AREA_FLEX[t.asignatura] ?? "OTRA";
      let p = out.find((x) => x.jornada === j && x.area === area && !x.nombre.includes("Grado único") && !x.nombre.includes("multigrado") && cabe(c, x, t));
      if (!p) { p = nuevaPlaza(area, j, sig(j, area), "sugerida"); out.push(p); }
      meter(c, p, t);
    }
  }
  return out.map(({ ocupados, ...v }) => { void ocupados; return v; });
}

/** HU-08: "Proponer vacante" desde una tarea: crea la plaza y la llena con otras tareas compatibles. */
export function proponerVacante(d: DatosVersion, rd: RulesData, tareaId: string): Vacante | null {
  const c = ctx(d, rd);
  const t0 = d.tareas.find((t) => t.id === tareaId);
  if (!t0 || t0.docenteId) return null;
  const j = c.jornadaDe.get(t0.seccionId)!;
  const area = AREA_VACANTE[t0.asignatura] ?? AREA_FLEX[t0.asignatura] ?? "OTRA";
  const n = d.vacantes.filter((v) => v.origen === "equipo" && v.area === area && v.jornada === j).length + 1;
  const p = nuevaPlaza(area, j, n, "equipo");
  meter(c, p, t0);
  const libres = tareasLibres(d).filter((t) => t.id !== t0.id && c.jornadaDe.get(t.seccionId) === j && !c.titular.has(t.seccionId));
  const mismas = libres.filter((t) => AREA_VACANTE[t.asignatura] === area).sort((a, b) => b.horas - a.horas);
  const otras = libres.filter((t) => AREA_VACANTE[t.asignatura] !== area && compatible(area, t.asignatura)).sort((a, b) => b.horas - a.horas);
  for (const t of [...mismas, ...otras]) if (cabe(c, p, t)) meter(c, p, t);
  const { ocupados, ...v } = p;
  void ocupados;
  return v;
}

/** Valida que una tarea pueda entrar en una vacante (arrastre "Agregar a vacante"). */
export function puedeAgregar(d: DatosVersion, rd: RulesData, v: Vacante, tareaId: string): string | null {
  const c = ctx(d, rd);
  const t = d.tareas.find((x) => x.id === tareaId);
  if (!t) return "Tarea no encontrada";
  if (t.docenteId) return "La tarea ya tiene docente";
  if (c.jornadaDe.get(t.seccionId) !== v.jornada) return "La tarea es de otra jornada";
  if (!compatible(v.area, t.asignatura)) return `${nombreAsignatura(t.asignatura, d.centro.fase, rd)} no es compatible con una plaza de ${NOMBRE_AREA[v.area] ?? v.area}`;
  const ocupados = new Set(v.tareaIds.flatMap((id) => [...(c.slots.get(id) ?? [])]));
  if (!cabe(c, { horas: v.horas, ocupados }, t)) return v.horas + t.horas > rd.limites.horasPorJornada ? "La plaza pasaría de 25 h" : "Choca en el tiempo con otra clase de la plaza";
  return null;
}
