/** Hojas de exporte (6.3). Ningún exporte incluye DUI ni teléfono (TF-09). */
import type { DatosVersion, Indicadores } from "@/lib/engine/types";
import type { RulesData } from "@/lib/rules/default";
import { nombreAsignatura } from "@/lib/rules/helpers";
import type { Candidato } from "@/lib/candidatos";

export type Hoja = { nombre: string; columnas: string[]; filas: (string | number)[][] };

const correoVisible = (id: string) => (id.startsWith("dui:") ? "" : id);

export function construirHojas(d: DatosVersion, ind: Indicadores, rd: RulesData, meta: { version: number; estado: string; turnoCE?: string | null }, candidatos: Record<string, Candidato[]> = {}): Hoja[] {
  const fase = d.centro.fase;
  const sec = new Map(d.secciones.map((s) => [s.id, s]));
  const tar = new Map(d.tareas.map((t) => [t.id, t]));
  const doc = new Map(d.docentes.map((x) => [x.id, x]));
  const N = (a: string) => nombreAsignatura(a as never, fase, rd);
  const propuesta = meta.estado === "lista" ? "" : " (BORRADOR)";

  const resumen: Hoja = {
    nombre: "Resumen", columnas: ["Indicador", "Valor"],
    filas: [
      ["CE", d.centro.codigo], ["Centro", d.centro.nombre], ["Grupo", d.centro.grupo ?? ""], ["Distrito", d.centro.distrito],
      ["Fase", fase], ["Tipo", d.centro.tipo], ["Versión", `${meta.version}${propuesta}`],
      ["Secciones", ind.secciones], ["Horas semanales", ind.horas], ["Horas sin docente", ind.horasPendientes],
      ["Cobertura (%)", ind.cobertura], ["Plazas vacantes propuestas (reorganizando)", ind.plazas],
      ["Plazas vacantes sin reorganizar", ind.plazasSinReorganizar], ["Choques", ind.choques],
      ["Obligaciones no cumplidas", ind.obligacionesIncumplidas], ["Violaciones duras", ind.violacionesDuras],
    ],
  };

  const horarios: Hoja = { nombre: "Horarios", columnas: ["CE", "Centro", "Grupo", "Fase", "Turno_2026", "Jornada_2027", "Sección", "Tipología", "Aula_multigrado", "Bloque", "Hora", ...rd.dias], filas: [] };
  for (const s of d.secciones) {
    const j = rd.jornadas[s.jornada];
    for (let b = 1; b <= 5; b++) {
      const celdas = rd.dias.map((_, di) => {
        const c = d.plan.find((x) => x.seccionId === s.id && x.dia === di && x.bloque === b);
        const t = c && tar.get(c.tareaId);
        return t ? `${N(t.asignatura)} — ${t.docenteId ? doc.get(t.docenteId)?.nombre ?? "" : "Docente pendiente"}` : "";
      });
      horarios.filas.push([d.centro.codigo, d.centro.nombre, d.centro.grupo ?? "", fase, s.turno2026, s.jornada === "M" ? "Mañana" : "Tarde", s.label, s.tipologia, s.aula ?? "", b, `${j.bloques[b - 1].inicio}–${j.bloques[b - 1].fin}`, ...celdas]);
    }
  }

  const asignacion: Hoja = { nombre: "Asignación", columnas: ["Sección", "Modalidad", "Asignatura", "Horas", "Docente", "Correo", "NIP", "Áreas_2026"], filas: [] };
  for (const t of d.tareas) {
    const s = sec.get(t.seccionId)!;
    const dd = t.docenteId ? doc.get(t.docenteId) : undefined;
    asignacion.filas.push([s.label, s.titular ? (s.aula ? "Multigrado" : "Grado único") : "Especialistas", N(t.asignatura), t.horas, dd?.nombre ?? "Docente pendiente", dd ? correoVisible(dd.id) : "", dd?.nip ?? "", dd?.areas.join(", ") ?? ""]);
  }

  const docentes: Hoja = { nombre: "Docentes", columnas: ["Docente", "Correo", "NIP", "Áreas_2026", "Horas_mañana", "Horas_tarde", "Horas_otros_CE", "Estado", "Obligación_no_cumplida"], filas: [] };
  const tieneBach = d.secciones.some((s) => s.grado >= 10);
  for (const x of d.docentes) {
    const mias = d.tareas.filter((t) => t.docenteId === x.id);
    const h = (j: string) => {
      const set = new Set<string>();
      for (const c of d.plan) { const t = tar.get(c.tareaId); const s = sec.get(c.seccionId)!; if (t?.docenteId === x.id && s.jornada === j) set.add(`${c.dia}-${c.bloque}`); }
      return set.size;
    };
    const asig = new Set(mias.map((t) => t.asignatura));
    const tit = mias.some((t) => sec.get(t.seccionId)?.titular);
    const falta = tit ? [] : (["LEN", "MAT", "ING"] as const).filter((a) => x.areas.includes(a) && !asig.has(a) && (a !== "ING" || tieneBach) && d.tareas.some((t) => t.asignatura === a)).map(N);
    docentes.filas.push([x.nombre, correoVisible(x.id), x.nip ?? "", x.areas.join(", "), h("M"), h("V"), x.horasExternas.M + x.horasExternas.V, mias.length ? (tit ? "Titular" : "Especialista") : "Sin carga", falta.join(", ")]);
  }

  const vacantes: Hoja = { nombre: "Vacantes", columnas: ["Plaza", "Etiqueta", "Área", "Jornada", "Horas", "Secciones", "Horario"], filas: [] };
  for (const v of d.vacantes) {
    const ts = v.tareaIds.map((id) => tar.get(id)).filter(Boolean) as typeof d.tareas;
    const horario = d.plan.filter((c) => v.tareaIds.includes(c.tareaId)).sort((a, b) => a.dia - b.dia || a.bloque - b.bloque)
      .map((c) => `${rd.dias[c.dia].slice(0, 2)} ${c.bloque}: ${sec.get(c.seccionId)?.label} ${N(tar.get(c.tareaId)!.asignatura)}`);
    vacantes.filas.push([v.nombre, "Propuesta", v.area, v.jornada === "M" ? "Mañana" : "Tarde", v.horas, [...new Set(ts.map((t) => sec.get(t.seccionId)?.label))].join("; "), [...new Set(horario)].join(" | ")]);
  }

  const cand: Hoja = { nombre: "Candidatos", columnas: ["Vacante", "Etiqueta", "Docente", "CE de origen", "Turno libre", "Áreas", "Horas libres", "Detalle"], filas: [] };
  for (const v of d.vacantes) for (const c of candidatos[v.id] ?? []) cand.filas.push([v.nombre, "Propuesta", c.nombre, `${c.centro} · ${c.centroNombre}`, c.turnoLibre, c.areas.join(", "), c.horasLibres, c.texto]);

  const alertas: Hoja = { nombre: "Alertas", columnas: ["Tipo", "Mensaje"], filas: d.alertas.map((a) => [a.tipo, a.mensaje]) };
  return [resumen, horarios, asignacion, docentes, vacantes, cand, alertas];
}

export function nombreArchivo(d: DatosVersion, version: number, ext: string) {
  const limpio = d.centro.nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return `${d.centro.codigo}_${limpio}_Horario2027_v${version}.${ext}`;
}
