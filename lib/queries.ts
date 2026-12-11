import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";

type Row = Record<string, unknown>;
export const rowsOf = <T = Row>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[]));

export interface FiltrosCE { q?: string; grupo?: string; departamento?: string; distrito?: string; tecnico?: string; estado?: string; page?: number }

/** HU-13: tablero filtrable por grupo, departamento, distrito, técnico y estado. */
export async function tablero(f: FiltrosCE) {
  const conds: SQL[] = [sql`true`];
  if (f.q) conds.push(sql`(c.codigo ILIKE ${"%" + f.q + "%"} OR unaccent_lower(c.nombre) LIKE unaccent_lower(${"%" + f.q + "%"}))`);
  if (f.grupo) conds.push(sql`c.grupo = ${f.grupo}`);
  if (f.departamento) conds.push(sql`c.departamento = ${f.departamento}`);
  if (f.distrito) conds.push(sql`c.distrito = ${f.distrito}`);
  if (f.tecnico === "sin") conds.push(sql`c.tecnico_id IS NULL`);
  else if (f.tecnico) conds.push(sql`c.tecnico_id = ${f.tecnico}::uuid`);
  if (f.estado) conds.push(sql`c.estado = ${f.estado}`);
  const where = sql.join(conds, sql` AND `);
  const page = Math.max(1, f.page ?? 1);
  const per = 50;
  const lista = rowsOf<{
    codigo: string; nombre: string; grupo: string | null; departamento: string | null; distrito: string; fase: number; tipo: string | null; estado: string;
    tecnico: string | null; cobertura: number | null; plazas: number | null; pendientes: number | null; version: number | null; lock_nombre: string | null; lock_desde: string | null;
  }>(await db.execute(sql`
    SELECT c.codigo, c.nombre, c.grupo, c.departamento, c.distrito, c.fase, c.tipo, c.estado,
      coalesce(u.nombre_corto, u.name, c.tecnico_nombre) AS tecnico,
      (v.indicadores->>'cobertura')::float AS cobertura, (v.indicadores->>'plazas')::int AS plazas,
      (v.indicadores->>'horasPendientes')::int AS pendientes, v.numero AS version,
      coalesce(lu.nombre_corto, lu.name) AS lock_nombre, to_char(l.acquired_at AT TIME ZONE 'America/El_Salvador', 'HH24:MI') AS lock_desde
    FROM centros c
    LEFT JOIN users u ON u.id = c.tecnico_id
    LEFT JOIN versiones v ON v.id = c.version_actual_id
    LEFT JOIN ce_locks l ON l.centro = c.codigo AND l.expires_at > now()
    LEFT JOIN users lu ON lu.id = l.user_id
    WHERE ${where}
    ORDER BY c.grupo NULLS LAST, c.departamento, c.distrito, c.codigo
    LIMIT ${per} OFFSET ${(page - 1) * per}`));
  const [tot] = rowsOf<{ n: number; sin_archivo: number; procesando: number; borrador: number; lista: number; plazas: number; pendientes: number }>(await db.execute(sql`
    SELECT count(*)::int AS n,
      count(*) FILTER (WHERE c.estado='sin_archivo')::int AS sin_archivo, count(*) FILTER (WHERE c.estado='procesando')::int AS procesando,
      count(*) FILTER (WHERE c.estado='borrador')::int AS borrador, count(*) FILTER (WHERE c.estado='lista')::int AS lista,
      coalesce(sum((v.indicadores->>'plazas')::int),0)::int AS plazas, coalesce(sum((v.indicadores->>'horasPendientes')::int),0)::int AS pendientes
    FROM centros c LEFT JOIN versiones v ON v.id = c.version_actual_id WHERE ${where}`));
  return { lista, total: tot, page, per };
}

export async function opcionesFiltro() {
  const grupos = rowsOf<{ v: string }>(await db.execute(sql`SELECT grupo AS v FROM centros WHERE grupo IS NOT NULL GROUP BY grupo ORDER BY length(grupo), grupo`)).map((r) => r.v);
  const deps = rowsOf<{ v: string }>(await db.execute(sql`SELECT DISTINCT departamento AS v FROM centros WHERE departamento IS NOT NULL ORDER BY 1`)).map((r) => r.v);
  const distritos = rowsOf<{ v: string; d: string }>(await db.execute(sql`SELECT DISTINCT distrito AS v, departamento AS d FROM centros ORDER BY 2, 1`));
  const tecnicos = rowsOf<{ id: string; nombre: string }>(await db.execute(sql`SELECT DISTINCT u.id, coalesce(u.nombre_corto, u.name) AS nombre FROM users u JOIN centros c ON c.tecnico_id = u.id ORDER BY 2`));
  return { grupos, deps, distritos, tecnicos };
}

/** Totales nacionales de vacantes por área y distrito (HU-13). */
export async function totalesVacantes() {
  return rowsOf<{ departamento: string; distrito: string; area: string; jornada: string; plazas: number; horas: number }>(await db.execute(sql`
    SELECT c.departamento, c.distrito, vac->>'area' AS area, vac->>'jornada' AS jornada, count(*)::int AS plazas, sum((vac->>'horas')::int)::int AS horas
    FROM centros c JOIN versiones v ON v.id = c.version_actual_id
    CROSS JOIN LATERAL jsonb_array_elements(v.datos->'vacantes') vac
    GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`));
}
