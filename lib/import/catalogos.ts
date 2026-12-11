/**
 * Lectura de catálogos nacionales (6.2):
 *   - Personal CGE (tabla de usuarios)  → parsePersonal
 *   - Archivo Maestro (catálogo de CE)  → parseMaestro
 * Lo usan el script de semillas y la pantalla de Administración.
 */
import Papa from "papaparse";
import { norm, titleCase, toInt } from "@/lib/text";

export type Rol = "tecnico" | "coordinacion" | "rrhh" | "admin" | "lectura";
export interface UsuarioSemilla {
  email: string;
  name: string;
  nombreCorto: string | null;
  cargo: string;
  movimiento: string | null;
  supervisor: string | null;
  modalidad: string | null;
  role: Rol;
  activo: boolean;
}

/* ─────────── Usuarios ─────────── */
function rolPorCargo(cargo: string): Rol {
  if (cargo === "CGE") return "admin";
  if (cargo === "SGE") return "coordinacion";
  return "tecnico";
}

export function parsePersonal(texto: string) {
  const personalRows = Papa.parse<string[]>(texto.replace(/^\uFEFF/, ""), { skipEmptyLines: false }).data;
  const hIdx = personalRows.findIndex((r) => r.includes("Nombre Completo"));
  const H = personalRows[hIdx].map((h) => h.trim());
  const col = (r: string[], name: string) => (r[H.indexOf(name)] ?? "").trim();

  const usuarios = new Map<string, UsuarioSemilla>();
  for (const r of personalRows.slice(hIdx + 1)) {
    const email = col(r, "Correo @edu.gob.sv").toLowerCase().replace(/\s/g, "");
    if (!email.endsWith("@edu.gob.sv")) continue;
    if (usuarios.has(email)) continue; // filas duplicadas (ej. Daniela Sánchez)
    const cargo = col(r, "Cargo").toUpperCase();
    const nombre = col(r, "Nombre Completo");
    usuarios.set(email, {
      email,
      name: nombre === nombre.toUpperCase() ? titleCase(nombre) : nombre.replace(/\s+/g, " "),
      nombreCorto: col(r, "Nombre Corto").replace(/\s+/g, " ") || null,
      cargo,
      movimiento: col(r, "Movimientos") || null,
      supervisor: col(r, "Supervisor a cargo") && col(r, "Supervisor a cargo") !== "N/A" ? col(r, "Supervisor a cargo") : null,
      modalidad: col(r, "Modalidad") || null,
      role: rolPorCargo(cargo),
      activo: col(r, "Estado").toLowerCase() === "activo",
    });
  }
  return [...usuarios.values()] as UsuarioSemilla[];
}

/* ─────────── Centros ─────────── */

function tipoPorNombre(nombre: string): "CENTRO ESCOLAR" | "COMPLEJO" | "INSTITUTO" {
  const n = norm(nombre);
  if (n.startsWith("COMPLEJO")) return "COMPLEJO";
  if (n.startsWith("INSTITUTO")) return "INSTITUTO";
  return "CENTRO ESCOLAR";
}
function turnoNorm(t: string) {
  const n = norm(t);
  if (!n) return null;
  if (n.includes("MATUTINO") && n.includes("VESPERTINO")) return "MATUTINO / VESPERTINO";
  if (n.startsWith("JORNADA")) return "JORNADA COMPLETA";
  if (n.startsWith("VES")) return "VESPERTINO";
  if (n.startsWith("MAT")) return "MATUTINO";
  return n;
}
/** 2.3: G1/G2 → fase del archivo (hasta cargar la clasificación); G3–G5 → Fase 2; sin dato → Fase 2 con alerta. */
function fase(grupo: string, faseCruda: string) {
  const g = toInt(grupo);
  const f = toInt(faseCruda);
  if (g !== null && g >= 3 && g <= 5) return { fase: 2, faseAlerta: false };
  if (f !== null && f >= 1 && f <= 3) return { fase: f, faseAlerta: false };
  return { fase: 2, faseAlerta: true };
}

export function parseMaestro(texto: string, listaUsuarios: { email: string; name: string; nombreCorto: string | null }[]) {
  const maestro = Papa.parse<Record<string, string>>(texto.replace(/^\uFEFF/, ""), {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  }).data;
  // Índice de técnicos para enlazar "NOMBRE DEL TGE" con users.id
  const tokens = (s: string) =>
    norm(s)
      .split(" ")
      .filter((w) => w.length > 2);
  // Apodos usados en el maestro que no coinciden con el archivo de personal
  const ALIAS_TGE: Record<string, string> = { "MAGUI GHIANO": "laura.ghiano@edu.gob.sv" };
  function buscarTecnico(nombreTge: string): string | null {
    const n = norm(nombreTge);
    if (!n) return null;
    if (ALIAS_TGE[n]) return ALIAS_TGE[n];
    const exact = listaUsuarios.find((u) => norm(u.nombreCorto ?? "") === n);
    if (exact) return exact.email;
    const [primero, ...resto] = tokens(nombreTge);
    const cands = listaUsuarios.filter((u) => {
      const full = tokens(`${u.name} ${u.nombreCorto ?? ""}`);
      if (!full.includes(primero)) return false;
      // apellido aproximado (Velázquez ~ Velásquez)
      return resto.every((t) => full.some((f) => f === t || (f.length > 4 && f.slice(0, 4) === t.slice(0, 4))));
    });
    return cands.length === 1 ? cands[0].email : null;
  }

  const sinTecnico = new Set<string>();
  const centros = maestro
    .filter((r) => r["CODIGO CE"]?.trim())
    .map((r) => {
      const tecnicoNombre = (r["NOMBRE DEL TGE"] ?? "").trim() || null;
      const tecnicoEmail = tecnicoNombre ? buscarTecnico(tecnicoNombre) : null;
      if (tecnicoNombre && !tecnicoEmail) sinTecnico.add(tecnicoNombre);
      const grupo = (r["BLOQUE"] ?? "").trim() || null;
      return {
        codigo: r["CODIGO CE"].trim(),
        nombre: (r["NOMBRE DE CE"] ?? "").trim().replace(/\s+/g, " "),
        grupo,
        zona: (r["ZONA GEOGRÁFICA"] ?? "").trim() || null,
        departamento: (r["DEPARTAMENTO"] ?? "").trim() || null,
        municipio: (r["MUNICIPIO"] ?? "").trim() || null,
        distrito: (r["DISTRITO"] ?? "").trim() || "SIN DISTRITO",
        area: (r["ZONA (URBANA/RURAL)"] ?? "").trim() || null,
        direccion: (r["DIRECCIÓN"] ?? "").trim() || null,
        coordenadas: (r["COORDENADAS"] ?? "").trim() || null,
        turno: turnoNorm(r["TURNO"] ?? ""),
        secciones: toInt(r["SECCIONES"]),
        docentesNum: toInt(r["DOCENTES"]),
        aulas: toInt(r["AULAS"]),
        matricula: toInt(r["MATRICULA"]),
        aulasIntegradas: (r["AULAS INTEGRADAS"] ?? "").trim() || null,
        plataforma: (r["PLATAFORMA"] ?? "").trim() || null,
        faseOrigen: (r["Fase"] ?? "").trim() || null,
        ...fase(grupo ?? "", r["Fase"] ?? ""),
        tipo: tipoPorNombre(r["NOMBRE DE CE"] ?? ""),
        directorNombre: (r["NOMBRE DEL DIRECTOR"] ?? "").trim() || null,
        directorCorreo: (r["CORREO INSTITUCIONAL DEL DIRECTOR"] ?? "").trim().toLowerCase() || null,
        tecnicoNombre,
        tecnicoEmail,
      };
    });
  return { centros, sinTecnico: [...sinTecnico] };
}
