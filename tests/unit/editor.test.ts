import { describe, it, expect } from "vitest";
import { generar, type FilaMotor } from "@/lib/engine/motor";
import { DEFAULT_RULES as rd } from "@/lib/rules/default";
import { evaluar, intercambiar, asignar } from "@/lib/editor/ops";
import { validar } from "@/lib/validate";
import { sugerirVacantes, proponerVacante } from "@/lib/engine/vacantes";

const CE = { codigo: "88888", nombre: "CE PRUEBA EDITOR", fase: 2, tipo: "CENTRO ESCOLAR", grupo: "B3", distrito: "D" };
const fila = (doc: string, g: number, sec: string, asig: string): FilaMotor => ({ centro: CE.codigo, docenteId: `${doc}@x`, nombre: doc.toUpperCase(), nip: null, turno: "MATUTINO", grado: g, opcion: "-", especializacion: "-", seccion: sec, asignatura: asig });
const filas = [
  fila("tit2", 2, "A", "Lenguaje"), fila("tit2", 2, "A", "Matemática"),
  ...[7, 8].flatMap((g) => [fila("len", g, "A", "Lenguaje"), fila("mat", g, "A", "Matemática"), fila("cie", g, "A", "Ciencias"), fila("ef", g, "A", "Educación Física")]),
];
const base = generar({ centro: CE, filas, historial: [], externos: [], aulas: [], rules: rd }).datos;
const s2 = base.secciones.find((s) => s.grado === 2)!;
const s7 = base.secciones.find((s) => s.grado === 7)!;
const at = (d: typeof base, sid: string, dia: number, b: number) => d.plan.find((c) => c.seccionId === sid && c.dia === dia && c.bloque === b)!;

describe("editor", () => {
  it("TF-23: intercambiar dos celdas no cambia la carga semanal", () => {
    const cells = base.plan.filter((c) => c.seccionId === s7.id);
    const a = cells[0], b = cells.find((c) => base.tareas.find((t) => t.id === c.tareaId)!.asignatura !== base.tareas.find((t) => t.id === a.tareaId)!.asignatura)!;
    const d2 = intercambiar(base, s7.id, a, b);
    const cuenta = (d: typeof base) => Object.fromEntries(d.tareas.map((t) => [t.id, d.plan.filter((c) => c.tareaId === t.id).length]));
    expect(cuenta(d2)).toEqual(cuenta(base));
    expect(at(d2, s7.id, b.dia, b.bloque).tareaId).toBe(a.tareaId);
  });
  it("TF-25: romper un bloque doble de Lenguaje en tipología A se rechaza", () => {
    expect(s2.tipologia).toBe("A");
    const len = base.plan.find((c) => c.seccionId === s2.id && c.tareaId.endsWith("#LEN"))!;
    const otra = base.plan.find((c) => c.seccionId === s2.id && c.dia !== len.dia && !c.tareaId.endsWith("#LEN") && !c.tareaId.endsWith("#MAT"))!;
    const r = evaluar(base, intercambiar(base, s2.id, len, otra), rd);
    expect(r.estado).toBe("prohibido");
    expect(r.motivo).toMatch(/Bloque doble roto/);
  });
  it("TF-26: asignar Inglés a quien nunca dio Inglés se rechaza", () => {
    const d = { ...base, secciones: base.secciones.map((s) => (s.id === s7.id ? { ...s, grado: 10, tipologia: "F" as const } : s)), tareas: [...base.tareas, { id: `${s7.id}#ING`, seccionId: s7.id, asignatura: "ING" as const, horas: 0, docenteId: null, fijado: false }] };
    const r = evaluar(d, asignar(d, `${s7.id}#ING`, "len@x"), rd);
    expect(r.estado).toBe("prohibido");
    expect(r.motivo).toMatch(/Solo especialistas de Inglés/);
  });
  it("TF-24: mover una clase donde su docente ya tiene clase en otra sección se rechaza con mensaje de choque", () => {
    const s8 = base.secciones.find((s) => s.grado === 8)!;
    // buscar una celda de LEN en 7A y una celda de 7A cuyo bloque esté ocupado por 'len' en 8A
    const lenCells = base.plan.filter((c) => c.seccionId === s7.id && c.tareaId.endsWith("#LEN"));
    const len8 = new Set(base.plan.filter((c) => c.seccionId === s8.id && base.tareas.find((t) => t.id === c.tareaId)!.docenteId === "len@x").map((c) => `${c.dia}-${c.bloque}`));
    const destino = base.plan.find((c) => c.seccionId === s7.id && len8.has(`${c.dia}-${c.bloque}`) && base.tareas.find((t) => t.id === c.tareaId)!.docenteId !== "len@x");
    if (!destino) return; // configuración sin choque posible
    const r = evaluar(base, intercambiar(base, s7.id, lenCells[0], destino), rd);
    expect(r.estado).toBe("prohibido");
    expect(r.motivo).toMatch(/Choque: \w+ ya tiene clase el \w+ \d\.ª en /);
  });
  it("TF-27: asignar un docente a una tarea pendiente baja las horas pendientes", () => {
    const t = base.tareas.find((x) => x.seccionId === s7.id && x.asignatura === "SOC")!;
    const d0 = asignar(base, t.id, null);
    const d1 = asignar(d0, t.id, "cie@x"); // SOC solo permite área SOC → prohibido
    expect(evaluar(d0, d1, rd).estado).toBe("prohibido");
    const ef = base.tareas.find((x) => x.seccionId === s7.id && x.asignatura === "TEC")!;
    const e0 = asignar(base, ef.id, null);
    const e1 = asignar(e0, ef.id, "cie@x");
    const pend = (d: typeof base) => d.tareas.filter((x) => !x.docenteId).reduce((a, x) => a + x.horas, 0);
    expect(pend(e1)).toBeLessThan(pend(e0));
  });
  it("TF-39/40: vacantes ≤ 25 h y sin dos clases en el mismo bloque", () => {
    const d = { ...base, tareas: base.tareas.map((t) => (base.secciones.find((s) => s.id === t.seccionId)!.titular ? t : { ...t, docenteId: null })) };
    const vs = sugerirVacantes(d, rd);
    for (const v of vs) {
      expect(v.horas).toBeLessThanOrEqual(25);
      const slots = d.plan.filter((c) => v.tareaIds.includes(c.tareaId)).map((c) => `${c.dia}-${c.bloque}`);
      expect(new Set(slots).size).toBe(slots.length);
    }
    const lenT = d.tareas.find((t) => t.seccionId === s7.id && t.asignatura === "LEN")!;
    const p = proponerVacante({ ...d, vacantes: [] }, rd, lenT.id)!;
    expect(p.nombre).toMatch(/Vacante propuesta · Lenguaje 1/);
    expect(p.tareaIds.length).toBeGreaterThan(1);
  });
  it("validador sin violaciones duras sobre la propuesta base", () => {
    expect(validar(base, rd).filter((v) => v.severidad === "dura")).toEqual([]);
  });
});
