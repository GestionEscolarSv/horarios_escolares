/**
 * Validador de reglas (HU-05, 3.6). Función pura: corre en el navegador al soltar y en el servidor al guardar.
 */
import type { RulesData } from "@/lib/rules/default";
import { afinidad, esDoble, maxPorDia, nombreAsignatura } from "@/lib/rules/helpers";
import type { DatosVersion, Celda, Tarea, Seccion, Jornada, Indicadores } from "@/lib/engine/types";

export type Severidad = "dura" | "advertencia";
export interface Violacion {
  severidad: Severidad;
  codigo:
    | "HORAS_SECCION" | "BLOQUE_VACIO" | "HORAS_ASIGNATURA" | "BLOQUE_DOBLE" | "MAX_DIA" | "AREA_PROHIBIDA"
    | "INGLES_SIN_ESPECIALISTA" | "CHOQUE" | "CARGA_JORNADA" | "GRADO_UNICO" | "MULTIGRADO" | "BACHILLERATO_TARDE"
    | "OBLIGACION" | "FASE1_DOBLES";
  mensaje: string;
  seccionId?: string;
  tareaId?: string;
  docenteId?: string;
  dia?: number;
  bloque?: number;
}

const ORD = ["1.ª", "2.ª", "3.ª", "4.ª", "5.ª"];
export const nombreBloque = (dia: number, bloque: number, rd: RulesData) =>
  `${rd.dias[dia].toLowerCase()} ${ORD[bloque - 1]}`;

export interface Indices {
  sec: Map<string, Seccion>;
  tarea: Map<string, Tarea>;
  celdasPorSeccion: Map<string, Celda[]>;
  celdasPorTarea: Map<string, Celda[]>;
  docNombre: Map<string, string>;
}

export function indexar(d: DatosVersion): Indices {
  const sec = new Map(d.secciones.map((s) => [s.id, s]));
  const tarea = new Map(d.tareas.map((t) => [t.id, t]));
  const celdasPorSeccion = new Map<string, Celda[]>();
  const celdasPorTarea = new Map<string, Celda[]>();
  for (const c of d.plan) {
    (celdasPorSeccion.get(c.seccionId) ?? celdasPorSeccion.set(c.seccionId, []).get(c.seccionId)!).push(c);
    (celdasPorTarea.get(c.tareaId) ?? celdasPorTarea.set(c.tareaId, []).get(c.tareaId)!).push(c);
  }
  return { sec, tarea, celdasPorSeccion, celdasPorTarea, docNombre: new Map(d.docentes.map((x) => [x.id, x.nombre])) };
}

export function etiquetaSeccion(s: Seccion | undefined) {
  return s?.label ?? "sección";
}

export function validar(d: DatosVersion, rd: RulesData): Violacion[] {
  const v: Violacion[] = [];
  const ix = indexar(d);
  const fase = d.centro.fase;
  const tieneBach = d.secciones.some((s) => s.grado >= 10);
  const docentes = new Map(d.docentes.map((x) => [x.id, x]));

  /* 1. Secciones: 25 bloques llenos, sin repetidos, bachillerato en la mañana */
  for (const s of d.secciones) {
    const celdas = ix.celdasPorSeccion.get(s.id) ?? [];
    const vistos = new Set<string>();
    for (const c of celdas) {
      const k = `${c.dia}-${c.bloque}`;
      if (vistos.has(k)) v.push({ severidad: "dura", codigo: "HORAS_SECCION", mensaje: `${s.label}: bloque ${nombreBloque(c.dia, c.bloque, rd)} repetido`, seccionId: s.id, dia: c.dia, bloque: c.bloque });
      vistos.add(k);
    }
    if (vistos.size !== rd.limites.horasSeccion)
      v.push({ severidad: "dura", codigo: "BLOQUE_VACIO", mensaje: `${s.label}: tiene ${vistos.size} de ${rd.limites.horasSeccion} bloques`, seccionId: s.id });
    if (s.grado >= 10 && s.jornada !== "M")
      v.push({ severidad: "dura", codigo: "BACHILLERATO_TARDE", mensaje: `${s.label}: el bachillerato va siempre en la mañana`, seccionId: s.id });
  }

  /* 2. Tareas: horas exactas, bloques dobles, máximo por día, afinidad */
  for (const t of d.tareas) {
    const s = ix.sec.get(t.seccionId);
    if (!s) continue;
    const celdas = ix.celdasPorTarea.get(t.id) ?? [];
    const nom = nombreAsignatura(t.asignatura, fase, rd);
    if (celdas.length !== t.horas)
      v.push({ severidad: "dura", codigo: "HORAS_ASIGNATURA", mensaje: `${s.label} · ${nom}: ${celdas.length} h de ${t.horas} h requeridas`, seccionId: s.id, tareaId: t.id });

    const porDia = new Map<number, number[]>();
    for (const c of celdas) (porDia.get(c.dia) ?? porDia.set(c.dia, []).get(c.dia)!).push(c.bloque);
    if (esDoble(t.asignatura, s.tipologia, rd)) {
      for (const [dia, bloques] of porDia) {
        bloques.sort((a, b) => a - b);
        let ok = bloques.length % 2 === 0;
        for (let i = 0; ok && i < bloques.length; i += 2) ok = bloques[i + 1] === bloques[i] + 1;
        if (!ok) v.push({ severidad: "dura", codigo: "BLOQUE_DOBLE", mensaje: `Bloque doble roto: ${s.label} · ${nom} el ${rd.dias[dia].toLowerCase()}`, seccionId: s.id, tareaId: t.id, dia });
      }
    } else {
      const max = maxPorDia(t.horas, rd);
      for (const [dia, bloques] of porDia)
        if (bloques.length > max)
          v.push({ severidad: "advertencia", codigo: "MAX_DIA", mensaje: `${s.label} · ${nom}: ${bloques.length} h el ${rd.dias[dia].toLowerCase()} (máximo sugerido ${max})`, seccionId: s.id, tareaId: t.id, dia });
    }

    if (t.docenteId) {
      const doc = docentes.get(t.docenteId);
      // En grado único el titular da las 25 h (incluido DP), así que no se valida afinidad por asignatura.
      if (doc && !s.titular && afinidad(doc.areas, t.asignatura, rd) <= 0) {
        if (t.asignatura === "ING")
          v.push({ severidad: "dura", codigo: "INGLES_SIN_ESPECIALISTA", mensaje: `Solo especialistas de Inglés: ${doc.nombre} no dio Inglés en 2026`, seccionId: s.id, tareaId: t.id, docenteId: doc.id });
        else
          v.push({ severidad: "dura", codigo: "AREA_PROHIBIDA", mensaje: `Área prohibida: ${doc.nombre} no puede dar ${nom} (áreas 2026: ${doc.areas.join(", ") || "—"})`, seccionId: s.id, tareaId: t.id, docenteId: doc.id });
      }
    }
  }

  /* 3. Grado único: un solo docente en toda la sección */
  for (const s of d.secciones.filter((x) => x.titular)) {
    const docs = new Set(d.tareas.filter((t) => t.seccionId === s.id && t.docenteId).map((t) => t.docenteId));
    if (docs.size > 1)
      v.push({ severidad: "dura", codigo: "GRADO_UNICO", mensaje: `${s.label}: grado único con ${docs.size} docentes`, seccionId: s.id });
  }

  /* 4. Multigrado: todas las secciones del aula con el mismo horario */
  const aulas = new Map<string, Seccion[]>();
  for (const s of d.secciones) if (s.aula) (aulas.get(s.aula) ?? aulas.set(s.aula, []).get(s.aula)!).push(s);
  const firma = (sid: string) =>
    (ix.celdasPorSeccion.get(sid) ?? [])
      .map((c) => `${c.dia}${c.bloque}${ix.tarea.get(c.tareaId)?.asignatura}`)
      .sort()
      .join("|");
  for (const [aula, secs] of aulas) {
    const f0 = firma(secs[0].id);
    if (secs.some((s) => firma(s.id) !== f0))
      v.push({ severidad: "dura", codigo: "MULTIGRADO", mensaje: `Aula multigrado ${aula}: las secciones tienen horarios distintos`, seccionId: secs[0].id });
  }

  /* 5. Choques y carga por jornada (dentro y entre CE) */
  const ocup = new Map<string, { seccionId: string; aula: string | null; externo?: string }>();
  const horas = new Map<string, number>(); // docente|jornada → horas
  for (const e of d.externos) {
    ocup.set(`${e.docenteId}|${e.jornada}|${e.dia}|${e.bloque}`, { seccionId: e.seccionId, aula: null, externo: e.centro });
  }
  for (const doc of d.docentes)
    for (const j of ["M", "V"] as Jornada[]) horas.set(`${doc.id}|${j}`, doc.horasExternas[j] ?? 0);

  for (const c of d.plan) {
    const t = ix.tarea.get(c.tareaId);
    const s = ix.sec.get(c.seccionId);
    if (!t?.docenteId || !s) continue;
    const key = `${t.docenteId}|${s.jornada}|${c.dia}|${c.bloque}`;
    const prev = ocup.get(key);
    // En un aula multigrado el mismo docente atiende todas sus secciones a la vez: no es choque.
    if (prev && !(prev.aula && prev.aula === s.aula)) {
      const nombre = ix.docNombre.get(t.docenteId) ?? t.docenteId;
      const donde = prev.externo ? `en el CE ${prev.externo}` : `en ${etiquetaSeccion(ix.sec.get(prev.seccionId))}`;
      v.push({ severidad: "dura", codigo: "CHOQUE", mensaje: `Choque: ${nombre} ya tiene clase el ${nombreBloque(c.dia, c.bloque, rd)} ${donde}`, seccionId: s.id, tareaId: t.id, docenteId: t.docenteId, dia: c.dia, bloque: c.bloque });
    } else if (!prev) {
      ocup.set(key, { seccionId: s.id, aula: s.aula });
      const hk = `${t.docenteId}|${s.jornada}`;
      horas.set(hk, (horas.get(hk) ?? 0) + 1);
    }
  }
  for (const [k, h] of horas) {
    if (h > rd.limites.horasPorJornada) {
      const [id, j] = k.split("|");
      v.push({ severidad: "dura", codigo: "CARGA_JORNADA", mensaje: `${ix.docNombre.get(id) ?? id}: ${h} h en la jornada de la ${j === "M" ? "mañana" : "tarde"} (máximo ${rd.limites.horasPorJornada})`, docenteId: id });
    }
  }

  /* 6. Fase 1: horas sueltas + 5 × tareas de bloque doble ≤ 15 */
  if (fase === 1) {
    const carga = new Map<string, number>();
    for (const t of d.tareas) {
      const s = ix.sec.get(t.seccionId);
      if (!t.docenteId || !s || s.titular) continue;
      carga.set(t.docenteId, (carga.get(t.docenteId) ?? 0) + (esDoble(t.asignatura, s.tipologia, rd) ? 5 : t.horas));
    }
    for (const [id, c] of carga)
      if (c > rd.limites.fase1Dobles)
        v.push({ severidad: "dura", codigo: "FASE1_DOBLES", mensaje: `${ix.docNombre.get(id)}: carga Fase 1 de ${c} (sueltas + 5 × dobles ≤ ${rd.limites.fase1Dobles})`, docenteId: id });
  }

  /* 7. Obligaciones (advertencia): quien dio LEN/MAT recibe al menos una; ING si hay bachillerato */
  for (const doc of d.docentes) {
    const asignadas = new Set(d.tareas.filter((t) => t.docenteId === doc.id).map((t) => t.asignatura));
    const esTitular = d.tareas.some((t) => t.docenteId === doc.id && ix.sec.get(t.seccionId)?.titular);
    for (const a of ["LEN", "MAT", "ING"] as const) {
      if (!doc.areas.includes(a) || esTitular) continue;
      if (a === "ING" && !tieneBach) continue;
      const hay = d.tareas.some((t) => t.asignatura === a);
      if (hay && !asignadas.has(a))
        v.push({ severidad: "advertencia", codigo: "OBLIGACION", mensaje: `Regla obligatoria: ${doc.nombre} dio ${nombreAsignatura(a, fase, rd)} en 2026 y no tiene ninguna sección`, docenteId: doc.id });
    }
  }

  return v;
}

export function resumen(v: Violacion[]) {
  return {
    duras: v.filter((x) => x.severidad === "dura").length,
    advertencias: v.filter((x) => x.severidad === "advertencia").length,
    choques: v.filter((x) => x.codigo === "CHOQUE").length,
    obligaciones: v.filter((x) => x.codigo === "OBLIGACION").length,
  };
}

export function calcularIndicadores(d: DatosVersion, rd: RulesData, plazasSinReorganizar?: number): Indicadores {
  const v = validar(d, rd);
  const r = resumen(v);
  const horas = d.tareas.reduce((a, t) => a + t.horas, 0);
  const pend = d.tareas.filter((t) => !t.docenteId).reduce((a, t) => a + t.horas, 0);
  // Meta reorganizando: ceil(horas del área / 25) por jornada
  const porArea = new Map<string, number>();
  const ix = indexar(d);
  for (const t of d.tareas.filter((x) => !x.docenteId)) {
    const s = ix.sec.get(t.seccionId)!;
    const area = ["LEN", "MAT", "CIE", "SOC", "ART", "ING"].includes(t.asignatura) ? t.asignatura : "FLEX";
    const k = `${s.jornada}|${area}`;
    porArea.set(k, (porArea.get(k) ?? 0) + t.horas);
  }
  // Las tareas flexibles rellenan plazas existentes; solo abren plaza propia si sobran.
  let plazas = 0;
  for (const j of ["M", "V"]) {
    let cap = 0;
    let flex = 0;
    for (const [k, h] of porArea) {
      if (!k.startsWith(j)) continue;
      if (k.endsWith("FLEX")) flex += h;
      else { const n = Math.ceil(h / rd.limites.horasPorJornada); plazas += n; cap += n * rd.limites.horasPorJornada - h; }
    }
    if (flex > cap) plazas += Math.ceil((flex - cap) / rd.limites.horasPorJornada);
  }
  return {
    secciones: d.secciones.length,
    horas,
    horasPendientes: pend,
    cobertura: horas ? Math.round(((horas - pend) / horas) * 1000) / 10 : 0,
    plazas,
    plazasSinReorganizar: plazasSinReorganizar ?? d.vacantes.length,
    choques: r.choques,
    obligacionesIncumplidas: r.obligaciones,
    violacionesDuras: r.duras,
  };
}
