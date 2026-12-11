/**
 * Lectura y validación del archivo de un CE (HU-02, sección 6.1).
 * Acepta .xlsx/.xls (SheetJS) y .csv (UTF-8 o Latin-1, separador coma o punto y coma).
 */
import * as XLSX from "xlsx";
import Papa from "papaparse";
import { createHash } from "node:crypto";
import { norm } from "@/lib/text";

export const MAX_BYTES = 10 * 1024 * 1024;

export interface FilaPlanta {
  fila: number;
  codigoCe: string;
  nombreCe: string;
  grado: number;
  opcion: string;
  especializacion: string;
  seccion: string;
  turno: "MATUTINO" | "VESPERTINO";
  turnoOriginal: string;
  asignatura: string;
  docenteId: string;
  correo: string | null;
  nombre: string;
  nip: string | null;
}

export interface AulaIntegrada { turno: string; seccion: string; grados: number[]; docente: string }
export interface Directivo { nombre: string; cargo: string; turno: string; grado: number | null; seccion: string; asignaturas: string[] }

export interface Problema { fila?: number; severidad: "error" | "advertencia"; tipo: string; mensaje: string }

export interface ResultadoLectura {
  filas: FilaPlanta[];
  centros: { codigo: string; nombre: string; filas: number }[];
  problemas: Problema[];
  aulas: AulaIntegrada[];
  directivos: Directivo[];
}

const H = (s: string) => norm(s).replace(/[^A-Z0-9]/g, "");
const COLS = {
  CODIGO_CE: ["CODIGOCE", "CODIGO", "CODIGODELCE"],
  NOMBRE_CE: ["NOMBRECE", "NOMBREDECE", "CENTROESCOLAR"],
  GRADO: ["GRADO"],
  OPCION: ["OPCION"],
  ESPECIALIZACION: ["ESPECIALIZACION", "ESPECIALIDAD"],
  SECCION: ["SECCION"],
  TURNO: ["TURNO"],
  ASIGNATURA_REVISADA: ["ASIGNATURAREVISADA"],
  ASIGNATURA_ORIGINAL: ["ASIGNATURAARCHIVOORIGINAL", "ASIGNATURA"],
  CORREO: ["CORREO", "CORREOINSTITUCIONAL", "CORREOCLASESEDUSV"],
  APELLIDOS: ["APELLIDOS"],
  NOMBRES: ["NOMBRES"],
  NIP: ["NIP"],
  DUI: ["DUI"],
} as const;
type Col = keyof typeof COLS;
const OBLIGATORIAS: Col[] = ["CODIGO_CE", "NOMBRE_CE", "GRADO", "SECCION", "TURNO", "APELLIDOS", "NOMBRES"];

/** Decodifica CSV probando UTF-8 estricto y luego Latin-1 (TF-03). */
export function decodeText(buf: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("latin1").decode(buf);
  }
}

function hojaAMatriz(ws: XLSX.WorkSheet): string[][] {
  return XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, raw: false, defval: "" }) as string[][];
}

function leerTablas(nombre: string, buf: Uint8Array): { principal: string[][]; aulas?: string[][]; directivos?: string[][] } {
  if (/\.csv$/i.test(nombre)) {
    const text = decodeText(buf);
    const r = Papa.parse<string[]>(text, { delimiter: "", skipEmptyLines: "greedy" });
    return { principal: r.data };
  }
  // raw:false + cellText → NIP "0111784" conserva sus ceros (TF-06)
  const wb = XLSX.read(buf, { type: "array", cellText: true, cellDates: false });
  const find = (n: string) => wb.SheetNames.find((s) => H(s) === H(n));
  const principal = wb.Sheets[find("DOCENTES") ?? wb.SheetNames[0]];
  const aulas = find("Aulas_Integradas");
  const dir = find("Directivos");
  return {
    principal: hojaAMatriz(principal),
    aulas: aulas ? hojaAMatriz(wb.Sheets[aulas]) : undefined,
    directivos: dir ? hojaAMatriz(wb.Sheets[dir]) : undefined,
  };
}

export function normTurno(t: string): "MATUTINO" | "VESPERTINO" | null {
  const n = norm(t);
  if (n.startsWith("MAT") || n.startsWith("JORNADA")) return "MATUTINO";
  if (n.startsWith("VES")) return "VESPERTINO";
  return null;
}

/** "1.º año bachillerato" suma 9; "7°" → 7. */
export function normGrado(g: string): number | null {
  const n = norm(g);
  const m = n.match(/\d+/);
  if (!m) return null;
  let v = parseInt(m[0], 10);
  if (/ANO|BACH/.test(n) && v <= 3) v += 9;
  return v;
}

export function hashDui(dui: string) {
  return createHash("sha256").update(`${process.env.DUI_SALT ?? ""}:${dui.replace(/\D/g, "")}`).digest("hex").slice(0, 24);
}

export function leerArchivo(nombre: string, buf: Uint8Array): ResultadoLectura {
  const problemas: Problema[] = [];
  if (buf.byteLength === 0) return { filas: [], centros: [], aulas: [], directivos: [], problemas: [{ severidad: "error", tipo: "Archivo", mensaje: "El archivo está vacío" }] };
  if (buf.byteLength > MAX_BYTES) return { filas: [], centros: [], aulas: [], directivos: [], problemas: [{ severidad: "error", tipo: "Archivo", mensaje: "El archivo supera 10 MB" }] };
  if (!/\.(xlsx|xls|csv)$/i.test(nombre)) return { filas: [], centros: [], aulas: [], directivos: [], problemas: [{ severidad: "error", tipo: "Archivo", mensaje: "Formato no admitido: usa .xlsx, .xls o .csv" }] };

  const { principal, aulas, directivos } = leerTablas(nombre, buf);
  // Encabezado: primera fila que contiene GRADO y SECCION
  const hi = principal.findIndex((r) => r.some((c) => H(c) === "GRADO") && r.some((c) => H(c) === "SECCION"));
  if (hi < 0) return { filas: [], centros: [], aulas: [], directivos: [], problemas: [{ severidad: "error", tipo: "Columnas", mensaje: "No se encontró la fila de encabezados (GRADO, SECCION…)" }] };
  const head = principal[hi].map(H);
  const idx = {} as Record<Col, number>;
  for (const [k, alias] of Object.entries(COLS) as [Col, readonly string[]][]) idx[k] = head.findIndex((h) => alias.includes(h));

  const faltan = OBLIGATORIAS.filter((c) => idx[c] < 0);
  if (idx.ASIGNATURA_REVISADA < 0 && idx.ASIGNATURA_ORIGINAL < 0) faltan.push("ASIGNATURA_REVISADA");
  if (faltan.length) problemas.push({ severidad: "error", tipo: "Columnas", mensaje: `Faltan columnas obligatorias: ${faltan.join(", ")}` });
  if (idx.CORREO < 0 && idx.DUI < 0) problemas.push({ severidad: "error", tipo: "Columnas", mensaje: "Falta CORREO o DUI para identificar docentes" });
  if (problemas.some((p) => p.severidad === "error")) return { filas: [], centros: [], aulas: [], directivos: [], problemas };

  const get = (r: string[], c: Col) => (idx[c] >= 0 ? String(r[idx[c]] ?? "").trim() : "");
  const filas: FilaPlanta[] = [];
  const vistos = new Set<string>();
  const apellidosPorCorreo = new Map<string, string>();
  let duplicadas = 0;

  principal.slice(hi + 1).forEach((r, i) => {
    const fila = hi + i + 2;
    if (r.every((c) => !String(c).trim())) return;
    const codigoCe = get(r, "CODIGO_CE").replace(/\.0$/, "");
    const grado = normGrado(get(r, "GRADO"));
    const turno = normTurno(get(r, "TURNO"));
    const asignatura = get(r, "ASIGNATURA_REVISADA") || get(r, "ASIGNATURA_ORIGINAL");
    const correo = get(r, "CORREO").toLowerCase().replace(/\s/g, "") || null;
    const dui = get(r, "DUI");
    const apellidos = get(r, "APELLIDOS");
    const nombres = get(r, "NOMBRES");

    if (!codigoCe) return problemas.push({ fila, severidad: "advertencia", tipo: "Fila", mensaje: "Fila sin CODIGO_CE (se omite)" });
    if (grado === null) return problemas.push({ fila, severidad: "advertencia", tipo: "Fila", mensaje: `Grado no reconocido "${get(r, "GRADO")}" (se omite)` });
    if (grado < 2 || grado > 11) return problemas.push({ fila, severidad: "advertencia", tipo: "Alcance", mensaje: `Grado ${grado}° fuera de alcance (se ignora la sección ${get(r, "SECCION")})` });
    if (!turno) return problemas.push({ fila, severidad: "advertencia", tipo: "Fila", mensaje: `Turno no reconocido "${get(r, "TURNO")}" (se omite)` });
    if (!asignatura) return problemas.push({ fila, severidad: "advertencia", tipo: "Asignatura", mensaje: "Fila sin asignatura (se omite)" });
    if (!correo && !dui) return problemas.push({ fila, severidad: "advertencia", tipo: "Docente", mensaje: "Fila sin correo ni DUI (se omite)" });
    if (!correo) problemas.push({ fila, severidad: "advertencia", tipo: "Docente", mensaje: `Docente sin correo (${nombres} ${apellidos}): se usa el DUI como llave interna` });
    if (correo) {
      const prev = apellidosPorCorreo.get(correo);
      if (prev && norm(prev) !== norm(apellidos)) problemas.push({ fila, severidad: "advertencia", tipo: "Docente", mensaje: `El correo ${correo} aparece con apellidos distintos (${prev} / ${apellidos})` });
      apellidosPorCorreo.set(correo, apellidos);
    }

    const opcion = grado >= 10 ? norm(get(r, "OPCION")) || "GENERAL" : "-";
    const especializacion = grado >= 10 && opcion.startsWith("TEC") ? norm(get(r, "ESPECIALIZACION")) || "-" : "-";
    const docenteId = correo ?? `dui:${hashDui(dui)}`;
    const key = [codigoCe, turno, grado, opcion, especializacion, norm(get(r, "SECCION")), norm(asignatura), docenteId].join("|");
    if (vistos.has(key)) { duplicadas++; return; }
    vistos.add(key);

    filas.push({
      fila, codigoCe, nombreCe: get(r, "NOMBRE_CE"), grado, opcion, especializacion,
      seccion: norm(get(r, "SECCION")), turno, turnoOriginal: get(r, "TURNO"), asignatura,
      docenteId, correo, nombre: `${nombres} ${apellidos}`.replace(/\s+/g, " ").trim(),
      nip: get(r, "NIP") || null,
    });
  });
  if (duplicadas) problemas.push({ severidad: "advertencia", tipo: "Duplicados", mensaje: `${duplicadas} filas duplicadas eliminadas` });
  if (!filas.length) problemas.push({ severidad: "error", tipo: "Archivo", mensaje: "No hay filas válidas para procesar" });

  const centros = new Map<string, { codigo: string; nombre: string; filas: number }>();
  for (const f of filas) {
    const c = centros.get(f.codigoCe) ?? { codigo: f.codigoCe, nombre: f.nombreCe, filas: 0 };
    c.filas++;
    centros.set(f.codigoCe, c);
  }

  const aulasOut: AulaIntegrada[] = [];
  if (aulas && aulas.length > 1) {
    const h = aulas[0].map(H);
    for (const r of aulas.slice(1)) {
      const at = (n: string) => String(r[h.indexOf(n)] ?? "").trim();
      const grados = h.map((x, i) => (x.startsWith("GRADO") ? normGrado(String(r[i] ?? "")) : null)).filter((g): g is number => g !== null && g >= 2 && g <= 9);
      if (grados.length >= 2) aulasOut.push({ turno: normTurno(at("TURNO")) ?? "MATUTINO", seccion: norm(at("SECCION")), grados, docente: at("DOCENTEACARGO") });
    }
  }
  const dirOut: Directivo[] = [];
  if (directivos && directivos.length > 1) {
    const h = directivos[0].map(H);
    for (const r of directivos.slice(1)) {
      const at = (pref: string) => String(r[h.findIndex((x) => x.startsWith(pref))] ?? "").trim();
      const nombre = at("NOMBRE");
      if (!nombre) continue;
      dirOut.push({
        nombre, cargo: at("CARGO"), turno: at("TURNO"), grado: normGrado(at("GRADO")), seccion: norm(at("SECCION")),
        asignaturas: h.map((x, i) => (x.startsWith("ASIGNATURA") ? String(r[i] ?? "").trim() : "")).filter(Boolean),
      });
    }
  }

  return { filas, centros: [...centros.values()], problemas, aulas: aulasOut, directivos: dirOut };
}
