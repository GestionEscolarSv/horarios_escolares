import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/session";
import { rowsOf, opcionesFiltro } from "@/lib/queries";
import { TecnicoSelect, FaseSelect, Importar } from "@/components/admin/Forms";

export const dynamic = "force-dynamic";

export default async function Centros({ searchParams }: { searchParams: Promise<{ q?: string; grupo?: string; distrito?: string; sin?: string; page?: string }> }) {
  await requireRole("admin", "coordinacion");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const conds = [sql`true`];
  if (sp.q) conds.push(sql`(codigo ILIKE ${"%" + sp.q + "%"} OR unaccent_lower(nombre) LIKE unaccent_lower(${"%" + sp.q + "%"}) OR unaccent_lower(distrito) LIKE unaccent_lower(${"%" + sp.q + "%"}))`);
  if (sp.grupo) conds.push(sql`grupo = ${sp.grupo}`);
  if (sp.sin === "1") conds.push(sql`tecnico_id IS NULL`);
  const where = sql.join(conds, sql` AND `);
  const lista = rowsOf<{ codigo: string; nombre: string; grupo: string | null; departamento: string; municipio: string; distrito: string; tipo: string; fase: number; fase_origen: string | null; fase_alerta: boolean; turno: string | null; matricula: number | null; secciones: number | null; tecnico_id: string | null; tecnico_nombre: string | null }>(
    await db.execute(sql`SELECT codigo, nombre, grupo, departamento, municipio, distrito, tipo, fase, fase_origen, fase_alerta, turno, matricula, secciones, tecnico_id, tecnico_nombre FROM centros WHERE ${where} ORDER BY length(grupo), grupo, departamento, distrito, codigo LIMIT 100 OFFSET ${(page - 1) * 100}`));
  const [{ n }] = rowsOf<{ n: number }>(await db.execute(sql`SELECT count(*)::int AS n FROM centros WHERE ${where}`));
  const [{ distritos }] = rowsOf<{ distritos: number }>(await db.execute(sql`SELECT count(DISTINCT distrito)::int AS distritos FROM centros`));
  const tecnicos = rowsOf<{ id: string; nombre: string }>(await db.execute(sql`SELECT id, coalesce(nombre_corto, name) AS nombre FROM users WHERE role IN ('tecnico','coordinacion','admin') AND activo ORDER BY 2`));
  const op = await opcionesFiltro();
  const qs = (p: number) => `?${new URLSearchParams({ ...(sp as Record<string, string>), page: String(p) })}`;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Catálogo de centros escolares</h1>
        <p className="text-sm text-slate-500">{n.toLocaleString()} centros en el filtro · {distritos} distritos. Cargado desde el Archivo Maestro (columnas CODIGO CE, NOMBRE DE CE, BLOQUE, DEPARTAMENTO, MUNICIPIO, DISTRITO, TURNO, NOMBRE DEL TGE).</p>
      </div>
      <div className="card grid gap-4 md:grid-cols-2">
        <Importar tipo="maestro" etiqueta="Importar Archivo Maestro (CSV)" ayuda="Crea o actualiza CE por código. Enlaza el técnico por “NOMBRE DEL TGE”. No borra propuestas ni cambia su estado." />
        <Importar tipo="clasificacion" etiqueta="Importar clasificación de centros (CSV)" ayuda="Columnas “Código del Centro” y “Ruta Curricular Asignada” (Fase 1, 2 o 3). Solo se aplica a G1 y G2; G3–G5 son Fase 2." />
      </div>
      <form className="flex flex-wrap gap-2" method="get">
        <input name="q" defaultValue={sp.q} placeholder="Código, nombre o distrito" className="input w-72" />
        <select name="grupo" defaultValue={sp.grupo ?? ""} className="input"><option value="">Todos los grupos</option>{op.grupos.map((g) => <option key={g}>{g}</option>)}</select>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="sin" value="1" defaultChecked={sp.sin === "1"} /> Sin técnico</label>
        <button className="btn-secondary">Filtrar</button>
      </form>
      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead><tr><th>Código</th><th>Centro</th><th>Grupo</th><th>Ubicación</th><th>Turno</th><th className="text-right">Matrícula</th><th>Fase</th><th>Técnico asignado</th></tr></thead>
          <tbody>
            {lista.map((c) => (
              <tr key={c.codigo}>
                <td className="font-mono"><Link className="text-mined-600 hover:underline" href={`/ce/${c.codigo}`}>{c.codigo}</Link></td>
                <td>{c.nombre}<div className="text-xs text-slate-500">{c.tipo}</div></td>
                <td>{c.grupo}</td>
                <td className="text-xs">{c.departamento}<br />{c.municipio} · <b>{c.distrito}</b></td>
                <td className="text-xs">{c.turno}</td>
                <td className="text-right">{c.matricula?.toLocaleString()}</td>
                <td><FaseSelect codigo={c.codigo} fase={c.fase} />{c.fase_alerta && <div className="text-[10px] text-amber-700">sin dato ({c.fase_origen ?? "vacío"})</div>}</td>
                <td><TecnicoSelect codigo={c.codigo} tecnicoId={c.tecnico_id} tecnicos={tecnicos} />{!c.tecnico_id && c.tecnico_nombre && <div className="text-[10px] text-amber-700">Maestro: {c.tecnico_nombre}</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-center gap-2 text-sm">
        {page > 1 && <Link className="btn-secondary" href={qs(page - 1)}>← Anterior</Link>}
        <span>Página {page} de {Math.max(1, Math.ceil(n / 100))}</span>
        {page * 100 < n && <Link className="btn-secondary" href={qs(page + 1)}>Siguiente →</Link>}
      </div>
    </div>
  );
}
