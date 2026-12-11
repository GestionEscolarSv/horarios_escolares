import Link from "next/link";
import { requireUser } from "@/lib/session";
import { tablero, opcionesFiltro } from "@/lib/queries";
import { EstadoBadge, Kpi } from "@/components/ui";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | undefined>>;

export default async function Tablero({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  const sp = await searchParams;
  // Un técnico ve por defecto sus CE asignados
  const tecnico = sp.tecnico ?? (user.role === "tecnico" ? user.id : undefined);
  const f = { q: sp.q, grupo: sp.grupo, departamento: sp.departamento, distrito: sp.distrito, tecnico: tecnico === "todos" ? undefined : tecnico, estado: sp.estado, page: Number(sp.page ?? 1) };
  const [{ lista, total, page, per }, op] = await Promise.all([tablero(f), opcionesFiltro()]);
  const qs = (extra: Record<string, string | number>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, ...extra }).filter(([, v]) => v !== undefined && v !== "") as [string, string][]);
    return `?${p.toString()}`;
  };
  const paginas = Math.ceil(total.n / per);

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold">Tablero de avance</h1>
          <p className="text-sm text-slate-500">Estado de la propuesta 2027 por centro escolar</p>
        </div>
        <Link href="/vacantes" className="btn-secondary">Totales de vacantes</Link>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-7">
        <Kpi label="CE en el filtro" value={total.n.toLocaleString()} />
        <Kpi label="Sin archivo" value={total.sin_archivo} />
        <Kpi label="Procesando" value={total.procesando} />
        <Kpi label="Borrador" value={total.borrador} tone="warn" />
        <Kpi label="Lista" value={total.lista} tone="ok" />
        <Kpi label="Horas sin docente" value={total.pendientes.toLocaleString()} tone={total.pendientes ? "warn" : undefined} />
        <Kpi label="Plazas propuestas" value={total.plazas} />
      </div>

      <form className="card flex flex-wrap items-end gap-2" method="get">
        <label className="text-xs">Buscar<br /><input name="q" defaultValue={sp.q} placeholder="Código o nombre" className="input w-52" /></label>
        <label className="text-xs">Grupo<br />
          <select name="grupo" defaultValue={sp.grupo ?? ""} className="input"><option value="">Todos</option>{op.grupos.map((g) => <option key={g}>{g}</option>)}</select>
        </label>
        <label className="text-xs">Departamento<br />
          <select name="departamento" defaultValue={sp.departamento ?? ""} className="input"><option value="">Todos</option>{op.deps.map((g) => <option key={g}>{g}</option>)}</select>
        </label>
        <label className="text-xs">Distrito<br />
          <select name="distrito" defaultValue={sp.distrito ?? ""} className="input w-48"><option value="">Todos</option>
            {op.distritos.filter((d) => !sp.departamento || d.d === sp.departamento).map((d) => <option key={d.v + d.d} value={d.v}>{d.v}</option>)}
          </select>
        </label>
        <label className="text-xs">Técnico<br />
          <select name="tecnico" defaultValue={tecnico ?? "todos"} className="input w-44"><option value="todos">Todos</option><option value="sin">Sin técnico</option>{op.tecnicos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select>
        </label>
        <label className="text-xs">Estado<br />
          <select name="estado" defaultValue={sp.estado ?? ""} className="input"><option value="">Todos</option><option value="sin_archivo">Sin archivo</option><option value="procesando">Procesando</option><option value="borrador">Borrador</option><option value="lista">Lista</option></select>
        </label>
        <button className="btn-primary">Filtrar</button>
        <Link href="/ce?tecnico=todos" className="btn-secondary">Limpiar</Link>
      </form>

      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead><tr><th>Código</th><th>Centro escolar</th><th>Grupo</th><th>Distrito</th><th>Fase</th><th>Técnico</th><th>Estado</th><th className="text-right">Cobertura</th><th className="text-right">Plazas</th><th>En edición</th></tr></thead>
          <tbody>
            {lista.map((c) => (
              <tr key={c.codigo} className="hover:bg-slate-50">
                <td className="font-mono"><Link className="text-mined-600 hover:underline" href={`/ce/${c.codigo}`}>{c.codigo}</Link></td>
                <td><Link href={`/ce/${c.codigo}`} className="hover:underline">{c.nombre}</Link><div className="text-xs text-slate-500">{c.tipo}</div></td>
                <td>{c.grupo}</td>
                <td>{c.distrito}<div className="text-xs text-slate-500">{c.departamento}</div></td>
                <td>{c.fase}</td>
                <td>{c.tecnico ?? <span className="text-slate-400">—</span>}</td>
                <td><EstadoBadge estado={c.estado} />{c.version && <span className="ml-1 text-xs text-slate-500">v{c.version}</span>}</td>
                <td className="text-right">{c.cobertura != null ? `${c.cobertura} %` : "—"}</td>
                <td className="text-right">{c.plazas ?? "—"}</td>
                <td className="text-xs">{c.lock_nombre ? <span className="badge bg-blue-50 text-blue-700">{c.lock_nombre} · {c.lock_desde}</span> : ""}</td>
              </tr>
            ))}
            {!lista.length && <tr><td colSpan={10} className="py-8 text-center text-slate-500">No hay centros con estos filtros.</td></tr>}
          </tbody>
        </table>
      </div>
      {paginas > 1 && (
        <div className="flex items-center justify-center gap-2 text-sm">
          {page > 1 && <Link className="btn-secondary" href={qs({ page: page - 1 })}>← Anterior</Link>}
          <span>Página {page} de {paginas}</span>
          {page < paginas && <Link className="btn-secondary" href={qs({ page: page + 1 })}>Siguiente →</Link>}
        </div>
      )}
    </div>
  );
}
