import { describe, it, expect } from "vitest";
import { generar, type FilaMotor, tipologiaDe, horasSeccion } from "@/lib/engine/motor";
import { validar, calcularIndicadores } from "@/lib/validate";
import { DEFAULT_RULES as rd } from "@/lib/rules/default";
import { afinidad } from "@/lib/rules/helpers";

const CE = { codigo: "99999", nombre: "CENTRO ESCOLAR DE PRUEBA", fase: 2, tipo: "CENTRO ESCOLAR", grupo: "B3", distrito: "SAN SALVADOR" };

function fila(doc: string, grado: number, sec: string, asig: string, turno: "MATUTINO" | "VESPERTINO" = "MATUTINO", opcion = "-", esp = "-"): FilaMotor {
  return { centro: CE.codigo, docenteId: `${doc}@clases.edu.sv`, nombre: doc.toUpperCase(), nip: null, turno, grado, opcion, especializacion: esp, seccion: sec, asignatura: asig };
}

function planta(): FilaMotor[] {
  const f: FilaMotor[] = [];
  // 2.° a 6.° con titular (grado único en centro escolar)
  ["a", "b", "c", "d", "e"].forEach((d, i) => { f.push(fila(`tit${d}`, i + 2, "A", "Lenguaje"), fila(`tit${d}`, i + 2, "A", "Matemática")); });
  // 7.° a 9.° especialistas
  for (const g of [7, 8, 9]) {
    f.push(fila("len1", g, "A", "Lenguaje"), fila("mat1", g, "A", "Matemática"), fila("cie1", g, "A", "Ciencias"), fila("soc1", g, "A", "Estudios Sociales"), fila("ef1", g, "A", "Educación Física"));
  }
  f.push(fila("len2", 7, "A", "Lenguaje"), fila("mat2", 8, "A", "Matemática"), fila("art1", 9, "A", "Artística"));
  return f;
}

describe("reglas 2.6 / 2.8", () => {
  it("TF-10: tipología E en Fase 2 (7.°)", () => {
    expect(tipologiaDe(7, 2, "-", false)).toBe("E");
    expect(Object.fromEntries(horasSeccion("E", rd))).toEqual({ LEN: 5, REM_LEN: 3, MAT: 5, REM_MAT: 2, CIE: 3, TEC: 1, DP: 4, SOC: 1, EF_ART: 1 });
  });
  it("todas las tipologías suman 25 h", () => {
    for (const t of ["A", "B", "C", "D", "E", "F", "G"] as const) expect(horasSeccion(t, rd).reduce((a, [, h]) => a + h, 0)).toBe(25);
  });
  it("TF-15: docente que solo dio Ed. Física no recibe LEN/MAT/CIE/ING/DP", () => {
    for (const a of ["LEN", "MAT", "CIE", "ING", "DP"] as const) expect(afinidad(["EF"], a, rd)).toBe(0);
    expect(afinidad(["EF"], "EF", rd)).toBe(10);
  });
});

describe("motor", () => {
  const { datos, plazasSinReorganizar } = generar({ centro: CE, filas: planta(), historial: [], externos: [], aulas: [], rules: rd });

  it("TF-08: cada sección tiene 25 h", () => {
    for (const s of datos.secciones) expect(datos.plan.filter((c) => c.seccionId === s.id).length).toBe(25);
  });
  it("TF-12: grado único con un solo docente", () => {
    const s5 = datos.secciones.find((s) => s.grado === 5)!;
    expect(s5.titular).toBe(true);
    const docs = new Set(datos.tareas.filter((t) => t.seccionId === s5.id).map((t) => t.docenteId));
    expect(docs.size).toBe(1);
  });
  it("TF-21: el validador reporta 0 violaciones duras", () => {
    const v = validar(datos, rd).filter((x) => x.severidad === "dura");
    expect(v).toEqual([]);
  });
  it("indicadores y vacantes", () => {
    const ind = calcularIndicadores(datos, rd, plazasSinReorganizar);
    expect(ind.horas).toBe(datos.secciones.length * 25);
    for (const v of datos.vacantes.filter((x) => !x.nombre.includes("Grado único"))) expect(v.horas).toBeLessThanOrEqual(25);
    console.log(ind, datos.vacantes.map((v) => `${v.nombre}: ${v.horas}h`));
  });
  it("TF-13: complejo con 5.° usa especialistas", () => {
    const f = planta().concat([fila("len1", 10, "A", "Lenguaje", "MATUTINO", "GENERAL")]);
    const r = generar({ centro: { ...CE, tipo: "COMPLEJO" }, filas: f, historial: [], externos: [], aulas: [], rules: rd });
    expect(r.datos.secciones.find((s) => s.grado === 5)!.titular).toBe(false);
    expect(r.datos.secciones.find((s) => s.grado === 4)!.titular).toBe(true);
  });
  it("TF-19: bachillerato vespertino 2026 queda en la mañana", () => {
    const f = planta().concat([fila("ing1", 11, "B", "Inglés", "VESPERTINO", "GENERAL")]);
    const r = generar({ centro: { ...CE, tipo: "COMPLEJO" }, filas: f, historial: [], externos: [], aulas: [], rules: rd });
    expect(r.datos.secciones.find((s) => s.grado === 11)!.jornada).toBe("M");
  });
  it("TF-14: aula integrada de 3.° y 4.° con mismo docente y horario, tipología B", () => {
    const r = generar({ centro: CE, filas: planta(), historial: [], externos: [], aulas: [{ turno: "MATUTINO", seccion: "A", grados: [3, 4], docente: "TITB" }], rules: rd });
    const [s3, s4] = [3, 4].map((g) => r.datos.secciones.find((s) => s.grado === g)!);
    expect(s3.tipologia).toBe("B");
    expect(s3.aula).toBe(s4.aula);
    const firma = (id: string) => r.datos.plan.filter((c) => c.seccionId === id).map((c) => `${c.dia}${c.bloque}${c.tareaId.split("#")[1]}`).sort().join();
    expect(firma(s3.id)).toBe(firma(s4.id));
    expect(validar(r.datos, rd).filter((x) => x.severidad === "dura")).toEqual([]);
  });
  it("TF-16: área 2026 cuenta en todos sus CE", () => {
    const f = planta().concat([fila("mina", 10, "A", "Ciencias", "MATUTINO", "GENERAL")]);
    const hist = [{ ...fila("mina", 10, "A", "Inglés", "MATUTINO", "GENERAL"), centro: "11550" }];
    const r = generar({ centro: { ...CE, tipo: "COMPLEJO" }, filas: f, historial: hist, externos: [], aulas: [], rules: rd });
    expect(r.datos.docentes.find((d) => d.id.startsWith("mina"))!.areas).toContain("ING");
  });
});
