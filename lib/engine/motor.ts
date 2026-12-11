/**
 * Motor de propuesta 2027 en TypeScript (sección 3). Resuelve un CE a la vez:
 *   1. Modelo del CE  2. Tareas  3. Asignación docente  4. Horario  5. Reparación  6. Vacantes
 *
 * Sustituye a los modelos CP-SAT del motor Python por heurísticas deterministas
 * (asignación voraz por escasez + búsqueda local en el horario), con las mismas reglas,
 * leídas de la tabla de reglas. El validador independiente (lib/validate) revisa el resultado.
 */
import type { Area, Asignatura, RulesData, Tipologia } from "@/lib/rules/default";
import { areaDe, afinidad, esDoble, maxPorDia } from "@/lib/rules/helpers";
import { norm } from "@/lib/text";
import type { Alerta, Celda, DatosVersion, DocenteCE, Jornada, ReservaExterna, Seccion, Tarea } from "./types";
import { sugerirVacantes } from "./vacantes";

export interface FilaMotor {
  centro: string;
  docenteId: string;
  nombre: string;
  nip: string | null;
  turno: "MATUTINO" | "VESPERTINO";
  grado: number;
  opcion: string;
  especializacion: string;
  seccion: string;
  asignatura: string;
}

export interface EntradaMotor {
  centro: { codigo: string; nombre: string; fase: number; tipo: string | null; grupo: string | null; distrito: string };
  filas: FilaMotor[]; // planta 2026 del CE
  historial: FilaMotor[]; // filas de los mismos docentes en otros CE
  externos: ReservaExterna[]; // bloques ya ocupados en otros CE
  aulas: { turno: string; seccion: string; grados: number[]; docente: string }[];
  directivos?: { nombre: string; asignaturas: string[] }[];
  fijados?: { tareas: Tarea[]; plan: Celda[] }; // cambios manuales que se respetan al regenerar
  rules: RulesData;
  semilla?: number;
}

export interface SalidaMotor { datos: DatosVersion; plazasSinReorganizar: number }

/* ───────────── utilidades ───────────── */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const ORD = (g: number) => (g >= 10 ? `${g - 9}.º año bach.` : `${g}.°`);

export function seccionId(ce: string, turno: string, grado: number, opcion: string, esp: string, letra: string) {
  return [ce, turno, grado, opcion, esp, letra].join("|");
}

export function tipologiaDe(grado: number, fase: number, opcion: string, multigrado: boolean): Tipologia {
  if (grado >= 10) return opcion.startsWith("TEC") ? "G" : "F";
  if (multigrado) return "B";
  if (grado === 2) return "A";
  if (grado <= 5) return fase === 1 ? "B" : "D";
  return fase === 1 ? "C" : "E";
}

export function tipoCentro(grados: number[], nombreTipo: string | null) {
  const min = Math.min(...grados);
  const max = Math.max(...grados);
  const tipo = min >= 10 ? "INSTITUTO" : max >= 10 ? "COMPLEJO" : "CENTRO ESCOLAR";
  return { tipo, alerta: nombreTipo && nombreTipo !== tipo ? `Tipo de centro: el catálogo dice "${nombreTipo}" pero los grados (${min}°–${max}°) corresponden a ${tipo}` : null };
}

/** Horas por asignatura de una sección (2.6). F y G: hora extra Remediación/Refuerzo según fase (solo cambia el nombre). */
export function horasSeccion(t: Tipologia, rd: RulesData): [Asignatura, number][] {
  return Object.entries(rd.horas[t]).filter(([, h]) => (h ?? 0) > 0) as [Asignatura, number][];
}

/* ───────────── motor ───────────── */
export function generar(e: EntradaMotor): SalidaMotor {
  const rd = e.rules;
  const alertas: Alerta[] = [];
  const ce = e.centro.codigo;
  const fase = [1, 2, 3].includes(e.centro.fase) ? e.centro.fase : 2;
  const random = rng(e.semilla ?? 20270101);

  /* Paso 1 · Modelo del CE */
  const filas = e.filas.filter((f) => f.grado >= 2 && f.grado <= 11);
  const grados = [...new Set(filas.map((f) => f.grado))];
  const { tipo, alerta: alertaTipo } = tipoCentro(grados.length ? grados : [2], e.centro.tipo);
  if (alertaTipo) alertas.push({ tipo: "Tipo de centro", mensaje: alertaTipo });
  const [guMin, guMax] = tipo === "COMPLEJO" ? rd.gradoUnico.complejo : tipo === "CENTRO ESCOLAR" ? rd.gradoUnico.centroEscolar : [99, 0];

  const secMap = new Map<string, Seccion>();
  for (const f of filas) {
    const id = seccionId(ce, f.turno, f.grado, f.opcion, f.especializacion, f.seccion);
    if (secMap.has(id)) continue;
    const jornada: Jornada = f.grado >= 10 || f.turno === "MATUTINO" ? "M" : "V";
    const esp = f.grado >= 10 ? ` · ${f.opcion.startsWith("TEC") ? "Técnico" : "General"}${f.especializacion !== "-" ? ` (${f.especializacion.toLowerCase()})` : ""}` : "";
    secMap.set(id, {
      id, grado: f.grado, opcion: f.opcion, especializacion: f.especializacion, letra: f.seccion, turno2026: f.turno, jornada,
      tipologia: tipologiaDe(f.grado, fase, f.opcion, false), titular: f.grado >= guMin && f.grado <= guMax, aula: null,
      label: `${ORD(f.grado)} ${f.seccion}${esp}${f.turno === "VESPERTINO" && f.grado < 10 ? " (V)" : ""}`,
    });
  }

  // Aulas integradas (multigrado)
  const docenteAula = new Map<string, string>(); // aula → nombre del docente a cargo
  e.aulas.forEach((a, i) => {
    const turno = a.turno.startsWith("VES") ? "VESPERTINO" : "MATUTINO";
    const secs = a.grados.map((g) => [...secMap.values()].find((s) => s.grado === g && s.turno2026 === turno && s.letra === a.seccion));
    if (secs.some((s) => !s) || secs.length < 2) {
      alertas.push({ tipo: "Multigrado", mensaje: `El aula integrada ${a.grados.join("°/")}° ${a.seccion} (${turno.toLowerCase()}) no coincide con las secciones del archivo: no se integra` });
      return;
    }
    const aula = `AULA-${i + 1}`;
    for (const s of secs as Seccion[]) Object.assign(s, { aula, titular: true, tipologia: "B" as Tipologia, label: `${s.label} · multigrado` });
    if (a.docente) docenteAula.set(aula, norm(a.docente));
  });
  const secciones = [...secMap.values()].sort((a, b) => a.jornada.localeCompare(b.jornada) || a.grado - b.grado || a.letra.localeCompare(b.letra));

  // Docentes: historial en todos sus CE
  const todas = [...filas, ...e.historial];
  const docMap = new Map<string, DocenteCE>();
  const secPorArea = new Map<string, Map<Area, Set<string>>>();
  const lenMatPorSec = new Map<string, Map<string, Set<Area>>>();
  for (const f of todas) {
    const area = areaDe(f.asignatura, rd);
    const sid = seccionId(f.centro, f.turno, f.grado, f.opcion, f.especializacion, f.seccion);
    const m = secPorArea.get(f.docenteId) ?? secPorArea.set(f.docenteId, new Map()).get(f.docenteId)!;
    (m.get(area) ?? m.set(area, new Set()).get(area)!).add(sid);
    const lm = lenMatPorSec.get(f.docenteId) ?? lenMatPorSec.set(f.docenteId, new Map()).get(f.docenteId)!;
    (lm.get(sid) ?? lm.set(sid, new Set()).get(sid)!).add(area);
  }
  const filasPorDoc = new Map<string, { ce: number; total: number }>();
  for (const f of todas) {
    const x = filasPorDoc.get(f.docenteId) ?? { ce: 0, total: 0 };
    x.total++;
    if (f.centro === ce) x.ce++;
    filasPorDoc.set(f.docenteId, x);
  }
  for (const f of filas) {
    let d = docMap.get(f.docenteId);
    if (!d) {
      const areasCount: Partial<Record<Area, number>> = {};
      for (const [a, s] of secPorArea.get(f.docenteId) ?? []) areasCount[a] = s.size;
      const titular2026 = [...(lenMatPorSec.get(f.docenteId)?.values() ?? [])].some((s) => s.has("LEN") && s.has("MAT"));
      const fp = filasPorDoc.get(f.docenteId)!;
      d = {
        id: f.docenteId, nombre: f.nombre, nip: f.nip, areas: Object.keys(areasCount) as Area[], areasCount, titular2026,
        turnos: [], share: fp.total ? fp.ce / fp.total : 1, directivo: false, continuidad: {}, horasExternas: { M: 0, V: 0 },
      };
      docMap.set(f.docenteId, d);
    }
    if (!d.turnos.includes(f.turno)) d.turnos.push(f.turno);
    const sid = seccionId(ce, f.turno, f.grado, f.opcion, f.especializacion, f.seccion);
    const a = areaDe(f.asignatura, rd);
    d.continuidad[sid] = [...new Set([...(d.continuidad[sid] ?? []), a])];
  }
  for (const x of e.externos) { const d = docMap.get(x.docenteId); if (d) d.horasExternas[x.jornada]++; }
  for (const dir of e.directivos ?? []) {
    if (![...docMap.values()].some((d) => norm(d.nombre) === norm(dir.nombre)))
      alertas.push({ tipo: "Directivo", mensaje: `Directivo con carga que no aparece en el archivo: ${dir.nombre} (${dir.asignaturas.join(", ") || "sin asignaturas"}). Agrégalo al archivo con su correo para asignarlo.` });
  }
  const docentes = [...docMap.values()];
  for (const d of docentes) if (d.id.startsWith("dui:")) alertas.push({ tipo: "Docente", mensaje: `${d.nombre} no tiene correo: se identifica por DUI (no visible)` });

  /* Paso 2 · Tareas */
  const tareas: Tarea[] = [];
  for (const s of secciones) for (const [asig, h] of horasSeccion(s.tipologia, rd)) tareas.push({ id: `${s.id}#${asig}`, seccionId: s.id, asignatura: asig, horas: h, docenteId: null, fijado: false });
  const tareaPorId = new Map(tareas.map((t) => [t.id, t]));
  const secPorId = new Map(secciones.map((s) => [s.id, s]));
  for (const ft of e.fijados?.tareas ?? []) {
    const t = tareaPorId.get(ft.id);
    if (t && ft.fijado) Object.assign(t, { docenteId: ft.docenteId, fijado: true });
  }

  /* Paso 3 · Asignación docente */
  const jornadasDoc = (d: DocenteCE) => new Set<Jornada>(d.turnos.map((t) => (t === "MATUTINO" ? "M" : "V")));
  const cap = (d: DocenteCE, j: Jornada) => {
    let c = rd.limites.horasPorJornada - d.horasExternas[j];
    if (d.share < 1) c = Math.min(c, Math.max(rd.limites.horasPorJornada * d.share, 1));
    return Math.floor(c);
  };
  const carga = new Map<string, number>(); // doc|jornada → horas
  const fase1 = new Map<string, number>(); // carga Fase 1 (sueltas + 5 × dobles)
  const titularEn = new Set<string>(); // doc|jornada ocupados como titulares
  const usar = (d: string, j: Jornada, h: number) => carga.set(`${d}|${j}`, (carga.get(`${d}|${j}`) ?? 0) + h);
  const usada = (d: string, j: Jornada) => carga.get(`${d}|${j}`) ?? 0;
  const elegible = (d: DocenteCE, s: Seccion) => s.grado >= 10 || jornadasDoc(d).has(s.jornada);

  for (const t of tareas.filter((x) => x.docenteId)) usar(t.docenteId!, secPorId.get(t.seccionId)!.jornada, t.horas);

  // 3a · Titulares (grado único y aulas multigrado)
  const unidades = new Map<string, Seccion[]>();
  for (const s of secciones.filter((x) => x.titular)) {
    const k = s.aula ?? s.id;
    (unidades.get(k) ?? unidades.set(k, []).get(k)!).push(s);
  }
  const pares: { u: string; d: DocenteCE; score: number }[] = [];
  for (const [u, secs] of unidades) {
    if (tareas.some((t) => secs.some((s) => s.id === t.seccionId) && t.fijado)) continue;
    const j = secs[0].jornada;
    for (const d of docentes) {
      if (!elegible(d, secs[0]) || cap(d, j) < rd.limites.horasSeccion) continue;
      let score = 0;
      const enSec = secs.some((s) => d.continuidad[s.id]);
      const tit = secs.some((s) => (d.continuidad[s.id] ?? []).includes("LEN") && (d.continuidad[s.id] ?? []).includes("MAT"));
      if (tit) score = rd.titular.pesoTitular2026;
      else if (d.areas.some((a) => ["LEN", "MAT", "CIE", "SOC", "ART"].includes(a))) score = rd.titular.pesoBasico;
      else score = rd.titular.pesoRespaldo;
      if (enSec) score += rd.titular.bonoSeccion;
      if (secs[0].aula && docenteAula.get(secs[0].aula) === norm(d.nombre)) score += rd.titular.bonoAulaIntegrada;
      pares.push({ u, d, score });
    }
  }
  pares.sort((a, b) => b.score - a.score || a.d.nombre.localeCompare(b.d.nombre));
  const unidadOk = new Set<string>();
  for (const p of pares) {
    const secs = unidades.get(p.u)!;
    const j = secs[0].jornada;
    if (unidadOk.has(p.u) || titularEn.has(`${p.d.id}|${j}`) || usada(p.d.id, j) + rd.limites.horasSeccion > cap(p.d, j)) continue;
    // Respaldo (Inglés/EF): solo si no queda otro recurso con mejor peso para esta unidad
    unidadOk.add(p.u);
    titularEn.add(`${p.d.id}|${j}`);
    usar(p.d.id, j, rd.limites.horasSeccion);
    for (const s of secs) for (const t of tareas) if (t.seccionId === s.id) t.docenteId = p.d.id;
  }

  // 3b · Especialistas
  const lenMatMayor = (d: DocenteCE): Area | null => {
    if (!(d.areas.includes("LEN") && d.areas.includes("MAT"))) return null;
    return (d.areasCount.LEN ?? 0) >= (d.areasCount.MAT ?? 0) ? "LEN" : "MAT";
  };
  const puntaje = (d: DocenteCE, t: Tarea, s: Seccion) => {
    const af = afinidad(d.areas, t.asignatura, rd);
    if (af <= 0) return -Infinity;
    let p = af * t.horas;
    const cont = d.continuidad[s.id] ?? [];
    const areaTarea = areaDe(t.asignatura, rd);
    if (cont.includes(areaTarea) || (t.asignatura.startsWith("REM_") && cont.includes(t.asignatura === "REM_LEN" ? "LEN" : "MAT")))
      p += rd.pesos.continuidad * t.horas;
    if (lenMatMayor(d) === t.asignatura) p += rd.pesos.preferenciaLenMat;
    // Inglés en CE sin bachillerato → remediación/refuerzo/EF/tecnología: ya lo cubre la matriz
    return p;
  };
  const puede = (d: DocenteCE, t: Tarea, s: Seccion) => {
    if (!elegible(d, s) || titularEn.has(`${d.id}|${s.jornada}`)) return false;
    if (usada(d.id, s.jornada) + t.horas > cap(d, s.jornada)) return false;
    if (fase === 1) {
      const add = esDoble(t.asignatura, s.tipologia, rd) ? 5 : t.horas;
      if ((fase1.get(d.id) ?? 0) + add > rd.limites.fase1Dobles) return false;
    }
    return afinidad(d.areas, t.asignatura, rd) > 0;
  };
  const asignar = (d: DocenteCE, t: Tarea, s: Seccion) => {
    t.docenteId = d.id;
    usar(d.id, s.jornada, t.horas);
    if (fase === 1) fase1.set(d.id, (fase1.get(d.id) ?? 0) + (esDoble(t.asignatura, s.tipologia, rd) ? 5 : t.horas));
  };
  const pendientes = () => tareas.filter((t) => !t.docenteId && !secPorId.get(t.seccionId)!.titular);

  // Obligatorias: quien dio LEN / MAT (e ING si hay bachillerato) recibe al menos una sección
  const tieneBach = secciones.some((s) => s.grado >= 10);
  for (const asig of ["LEN", "MAT", "ING"] as const) {
    if (asig === "ING" && !tieneBach) continue;
    const obligados = docentes
      .filter((d) => d.areas.includes(asig) && ![...titularEn].some((k) => k.startsWith(`${d.id}|`)))
      .sort((a, b) => (a.areasCount[asig] ?? 0) - (b.areasCount[asig] ?? 0));
    for (const d of obligados) {
      if (tareas.some((t) => t.docenteId === d.id && t.asignatura === asig)) continue;
      const cands = pendientes()
        .filter((t) => t.asignatura === asig && puede(d, t, secPorId.get(t.seccionId)!))
        .sort((a, b) => puntaje(d, b, secPorId.get(b.seccionId)!) - puntaje(d, a, secPorId.get(a.seccionId)!));
      if (cands[0]) asignar(d, cands[0], secPorId.get(cands[0].seccionId)!);
    }
  }

  // Voraz por escasez: primero las asignaturas de área, luego las flexibles
  const FLEX = new Set<Asignatura>(["TEC", "REM_LEN", "REM_MAT", "EF", "EF_ART"]);
  const orden = pendientes().map((t) => {
    const s = secPorId.get(t.seccionId)!;
    return { t, s, n: docentes.filter((d) => afinidad(d.areas, t.asignatura, rd) > 0 && elegible(d, s)).length };
  }).sort((a, b) => Number(FLEX.has(a.t.asignatura)) - Number(FLEX.has(b.t.asignatura)) || a.n - b.n || b.t.horas - a.t.horas);
  for (const { t, s } of orden) {
    if (t.docenteId) continue;
    let best: DocenteCE | null = null;
    let bestP = -Infinity;
    for (const d of docentes) {
      if (!puede(d, t, s)) continue;
      // pequeña preferencia por concentrar carga en quien ya está en la sección (menos choques)
      const p = puntaje(d, t, s) + (tareas.some((x) => x.docenteId === d.id && x.seccionId === s.id) ? 2 : 0);
      if (p > bestP) { bestP = p; best = d; }
    }
    if (best) asignar(best, t, s);
  }

  /* Paso 4 · Horario por sección: construcción aleatorizada + búsqueda local + rondas de "deshacer y rehacer" */
  const plan: Celda[] = [];
  const ocup = new Map<string, Set<string>>(); // doc|j|d|b → secciones (o "EXT:ce") que lo ocupan
  const okey = (doc: string, j: Jornada, d: number, b: number) => `${doc}|${j}|${d}|${b}`;
  for (const x of e.externos) ocup.set(okey(x.docenteId, x.jornada, x.dia, x.bloque), new Set([`EXT:${x.centro}`]));
  const fijadasPorSec = new Map<string, Celda[]>();
  for (const c of e.fijados?.plan ?? []) if (c.fijado && secPorId.has(c.seccionId) && tareaPorId.has(c.tareaId)) (fijadasPorSec.get(c.seccionId) ?? fijadasPorSec.set(c.seccionId, []).get(c.seccionId)!).push(c);

  const lideres = secciones.filter((s) => !s.aula || secciones.find((x) => x.aula === s.aula) === s);
  const presion = (s: Seccion) => tareas.filter((t) => t.seccionId === s.id && t.docenteId).reduce((a, t) => a + usada(t.docenteId!, s.jornada), 0);
  lideres.sort((a, b) => presion(b) - presion(a));

  /** libre = el docente no está ocupado por OTRA sección (o es pendiente) */
  const libre = (doc: string | null, j: Jornada, d: number, b: number, sid: string) => {
    if (!doc) return true;
    const o = ocup.get(okey(doc, j, d, b));
    return !o || (o.size === 1 && o.has(sid));
  };
  type Grid = (string | null)[][];
  const grids = new Map<string, Grid>();
  const marcar = (s: Seccion, g: Grid, on: boolean) => {
    for (let d = 0; d < 5; d++) for (let b = 1; b <= 5; b++) {
      const tid = g[d][b];
      const doc = tid ? tareaPorId.get(tid)!.docenteId : null;
      if (!doc) continue;
      const k = okey(doc, s.jornada, d, b);
      const set = ocup.get(k) ?? ocup.set(k, new Set()).get(k)!;
      if (on) set.add(s.id); else { set.delete(s.id); if (!set.size) ocup.delete(k); }
    }
  };
  const conflictos = (s: Seccion, g: Grid) => {
    let n = 0;
    for (let d = 0; d < 5; d++) for (let b = 1; b <= 5; b++) { const tid = g[d][b]; if (tid && !libre(tareaPorId.get(tid)!.docenteId, s.jornada, d, b, s.id)) n++; }
    return n;
  };
  const PARES = [[2, 3], [4, 5], [1, 2], [3, 4]];

  const construir = (s: Seccion, intentos: number): Grid => {
    const ts = tareas.filter((t) => t.seccionId === s.id);
    // huecos libres del docente en esta jornada: los más ocupados se colocan primero
    const holgura = (t: Tarea) => {
      if (!t.docenteId) return 99;
      let n = 0;
      for (let d = 0; d < 5; d++) for (let b = 1; b <= 5; b++) if (libre(t.docenteId, s.jornada, d, b, s.id)) n++;
      return n - t.horas;
    };
    let mejor: { grid: Grid; conf: number } | null = null;
    for (let intento = 0; intento < intentos; intento++) {
      const grid: Grid = Array.from({ length: 5 }, () => Array(6).fill(null));
      for (const c of fijadasPorSec.get(s.id) ?? []) grid[c.dia][c.bloque] = c.tareaId;
      const cuenta = (tid: string) => grid.reduce((a, row) => a + row.filter((x) => x === tid).length, 0);
      const dobles = ts.filter((t) => esDoble(t.asignatura, s.tipologia, rd)).sort((a, b) => holgura(a) - holgura(b));
      const sueltas = ts.filter((t) => !esDoble(t.asignatura, s.tipologia, rd)).map((t) => ({ t, h: holgura(t) + random() * 2 })).sort((a, b) => a.h - b.h).map((x) => x.t);
      const dias = [0, 1, 2, 3, 4].sort(() => random() - 0.5);
      const paresLibres = (t: Tarea, d: number) => PARES.filter(([a, b]) => !grid[d][a] && !grid[d][b])
        .sort((x, y) => Number(!libre(t.docenteId, s.jornada, d, x[0], s.id) || !libre(t.docenteId, s.jornada, d, x[1], s.id)) - Number(!libre(t.docenteId, s.jornada, d, y[0], s.id) || !libre(t.docenteId, s.jornada, d, y[1], s.id)) || random() - 0.5);
      for (const t of dobles) {
        let faltan = t.horas - cuenta(t.id);
        for (const d of dias) {
          if (faltan < 2) break;
          if (grid[d].some((x) => x === t.id)) continue;
          const op = paresLibres(t, d)[0];
          if (op) { grid[d][op[0]] = t.id; grid[d][op[1]] = t.id; faltan -= 2; }
        }
        for (const d of dias) {
          if (faltan < 2) break;
          const op = paresLibres(t, d)[0];
          if (op) { grid[d][op[0]] = t.id; grid[d][op[1]] = t.id; faltan -= 2; }
        }
      }
      for (const t of sueltas) {
        let faltan = t.horas - cuenta(t.id);
        const max = maxPorDia(t.horas, rd);
        for (let ronda = 0; ronda < 2 && faltan > 0; ronda++) {
          const huecos: [number, number, number][] = [];
          for (let d = 0; d < 5; d++) for (let b = 1; b <= 5; b++) if (!grid[d][b]) huecos.push([d, b, random()]);
          huecos.sort((x, y) => {
            const lx = libre(t.docenteId, s.jornada, x[0], x[1], s.id) ? 0 : 1;
            const ly = libre(t.docenteId, s.jornada, y[0], y[1], s.id) ? 0 : 1;
            const cx = grid[x[0]].filter((z) => z === t.id).length;
            const cy = grid[y[0]].filter((z) => z === t.id).length;
            return lx - ly || cx - cy || x[2] - y[2];
          });
          for (const [d, b] of huecos) {
            if (faltan <= 0) break;
            if (grid[d][b]) continue;
            if (ronda === 0 && grid[d].filter((z) => z === t.id).length >= max) continue;
            grid[d][b] = t.id; faltan--;
          }
        }
      }
      // búsqueda local: intercambiar celdas sueltas (o pares de bloque doble del mismo día) para quitar choques
      const choca = (d: number, b: number) => { const tid = grid[d][b]; return !!tid && !libre(tareaPorId.get(tid)!.docenteId, s.jornada, d, b, s.id); };
      const suelta = (tid: string | null) => !!tid && !esDoble(tareaPorId.get(tid)!.asignatura, s.tipologia, rd) && !(fijadasPorSec.get(s.id) ?? []).some((c) => c.tareaId === tid);
      for (let it = 0; it < 4; it++) {
        let mejora = false;
        for (let d = 0; d < 5; d++) for (let b = 1; b <= 5; b++) {
          if (!choca(d, b) || !suelta(grid[d][b])) continue;
          for (let d2 = 0; d2 < 5 && choca(d, b); d2++) for (let b2 = 1; b2 <= 5 && choca(d, b); b2++) {
            const x = grid[d][b]!, y = grid[d2][b2];
            if (!suelta(y) || y === x) continue;
            if (libre(tareaPorId.get(x)!.docenteId, s.jornada, d2, b2, s.id) && libre(tareaPorId.get(y!)!.docenteId, s.jornada, d, b, s.id)) { grid[d][b] = y; grid[d2][b2] = x; mejora = true; }
          }
        }
        if (!mejora) break;
      }
      const conf = conflictos(s, grid);
      if (!mejor || conf < mejor.conf) mejor = { grid, conf };
      if (conf === 0) break;
    }
    return mejor!.grid;
  };

  // Primera pasada
  for (const s of lideres) { const g = construir(s, 40); grids.set(s.id, g); marcar(s, g, true); }
  // Rondas: las secciones con choques se deshacen y se vuelven a construir (también las que les estorban)
  for (let ronda = 0; ronda < 8; ronda++) {
    const malas = lideres.filter((s) => conflictos(s, grids.get(s.id)!) > 0);
    if (!malas.length) break;
    const rehacer = new Set<Seccion>(malas);
    for (const s of malas) {
      const g = grids.get(s.id)!;
      for (let d = 0; d < 5; d++) for (let b = 1; b <= 5; b++) {
        const doc = g[d][b] ? tareaPorId.get(g[d][b]!)!.docenteId : null;
        if (!doc) continue;
        for (const otra of ocup.get(okey(doc, s.jornada, d, b)) ?? []) { const o = secPorId.get(otra); if (o && ronda % 2 === 1) rehacer.add(o); }
      }
    }
    const orden = [...rehacer].sort(() => random() - 0.5);
    for (const s of orden) marcar(s, grids.get(s.id)!, false);
    for (const s of orden) { const g = construir(s, 60); grids.set(s.id, g); marcar(s, g, true); }
  }

  // Confirmar plan (también para las demás secciones del aula multigrado)
  for (const s of lideres) {
    const g = grids.get(s.id)!;
    const aulaSecs = s.aula ? secciones.filter((x) => x.aula === s.aula) : [s];
    for (let d = 0; d < 5; d++) for (let b = 1; b <= 5; b++) {
      const tid = g[d][b];
      if (!tid) continue;
      const t = tareaPorId.get(tid)!;
      const fijado = (fijadasPorSec.get(s.id) ?? []).some((c) => c.dia === d && c.bloque === b);
      for (const sx of aulaSecs) {
        const tx = sx === s ? t : tareaPorId.get(`${sx.id}#${t.asignatura}`);
        if (tx) plan.push({ seccionId: sx.id, dia: d, bloque: b, tareaId: tx.id, fijado });
      }
    }
  }

  /* Paso 5 · Reparación: tareas que siguen chocando pasan a "Docente pendiente" */
  const vistos = new Map<string, string>(); // doc|j|d|b → tareaId
  for (const x of e.externos) vistos.set(`${x.docenteId}|${x.jornada}|${x.dia}|${x.bloque}`, "EXT");
  const quitar = new Set<string>();
  for (const c of plan) {
    const t = tareaPorId.get(c.tareaId)!;
    const s = secPorId.get(c.seccionId)!;
    if (!t.docenteId || t.fijado) continue;
    const k = `${t.docenteId}|${s.jornada}|${c.dia}|${c.bloque}`;
    const prev = vistos.get(k);
    if (prev && prev !== "EXT" && s.aula && secPorId.get(tareaPorId.get(prev)!.seccionId)!.aula === s.aula) continue;
    if (prev && prev !== c.tareaId) {
      // se libera la tarea más corta del choque
      const otra = prev === "EXT" ? null : tareaPorId.get(prev)!;
      quitar.add(otra && !otra.fijado && otra.horas < t.horas ? otra.id : t.id);
    } else vistos.set(k, c.tareaId);
  }
  // Antes de dejar pendiente, se intenta pasar la tarea a otro docente permitido que esté libre en esos bloques
  const ocupado = new Set<string>();
  for (const x of e.externos) ocupado.add(okey(x.docenteId, x.jornada, x.dia, x.bloque));
  for (const c of plan) {
    const t = tareaPorId.get(c.tareaId)!;
    if (t.docenteId && !quitar.has(t.id)) ocupado.add(okey(t.docenteId, secPorId.get(c.seccionId)!.jornada, c.dia, c.bloque));
  }
  for (const id of quitar) {
    const t = tareaPorId.get(id)!;
    const s = secPorId.get(t.seccionId)!;
    const nombre = docMap.get(t.docenteId!)?.nombre ?? t.docenteId;
    if (s.titular) {
      const unidad = s.aula ? secciones.filter((x) => x.aula === s.aula).map((x) => x.id) : [s.id];
      for (const x of tareas) if (unidad.includes(x.seccionId)) x.docenteId = null;
      alertas.push({ tipo: "Choque", mensaje: `${nombre} tenía choques en ${s.label}: toda la unidad queda con Docente pendiente`, ref: s.id });
      continue;
    }
    const celdas = plan.filter((c) => c.tareaId === t.id);
    usar(t.docenteId!, s.jornada, -t.horas);
    if (fase === 1) fase1.set(t.docenteId!, (fase1.get(t.docenteId!) ?? 0) - (esDoble(t.asignatura, s.tipologia, rd) ? 5 : t.horas));
    const previo = t.docenteId;
    t.docenteId = null;
    const alternativa = docentes
      .filter((d) => d.id !== previo && puede(d, t, s) && celdas.every((c) => !ocupado.has(okey(d.id, s.jornada, c.dia, c.bloque))))
      .sort((a, b) => puntaje(b, t, s) - puntaje(a, t, s))[0];
    if (alternativa) {
      asignar(alternativa, t, s);
      for (const c of celdas) ocupado.add(okey(alternativa.id, s.jornada, c.dia, c.bloque));
      alertas.push({ tipo: "Reasignación", mensaje: `${s.label} · ${t.asignatura}: ${nombre} tenía choques; se propone a ${alternativa.nombre}`, ref: t.id });
    } else {
      alertas.push({ tipo: "Choque", mensaje: `${nombre} tenía choques en ${s.label} · ${t.asignatura}: la tarea queda con Docente pendiente`, ref: t.id });
    }
  }

  // Tareas pendientes: última oportunidad con docentes que tengan horas libres y esos bloques desocupados
  for (const t of tareas) {
    const s = secPorId.get(t.seccionId)!;
    if (t.docenteId || s.titular) continue;
    const celdas = plan.filter((c) => c.tareaId === t.id);
    const alt = docentes
      .filter((d) => puede(d, t, s) && celdas.every((c) => !ocupado.has(okey(d.id, s.jornada, c.dia, c.bloque))))
      .sort((a, b) => puntaje(b, t, s) - puntaje(a, t, s))[0];
    if (alt) { asignar(alt, t, s); for (const c of celdas) ocupado.add(okey(alt.id, s.jornada, c.dia, c.bloque)); }
  }

  for (const d of docentes)
    if (!tareas.some((t) => t.docenteId === d.id))
      alertas.push({ tipo: "Docente sin carga", mensaje: `${d.nombre} (áreas 2026: ${d.areas.join(", ") || "—"}) no recibió carga en este CE: revisa si puede cubrir tareas flexibles o una vacante` });

  /* Paso 6 · Vacantes */
  const datos: DatosVersion = {
    centro: { codigo: ce, nombre: e.centro.nombre, fase, tipo, grupo: e.centro.grupo, distrito: e.centro.distrito },
    secciones, tareas, plan, docentes, externos: e.externos, vacantes: [], alertas,
  };
  datos.vacantes = sugerirVacantes(datos, rd);
  return { datos, plazasSinReorganizar: datos.vacantes.length };
}
