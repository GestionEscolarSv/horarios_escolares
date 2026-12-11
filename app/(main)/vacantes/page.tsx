import { requireUser } from "@/lib/session";
import { totalesVacantes } from "@/lib/queries";

export const dynamic = "force-dynamic";
const AREAS = ["LEN", "MAT", "CIE", "SOC", "ART", "ING", "EF", "OTRA"];

export default async function Vacantes() {
  await requireUser();
  const t = await totalesVacantes();
  const porArea = AREAS.map((a) => ({ a, plazas: t.filter((r) => r.area === a).reduce((s, r) => s + r.plazas, 0) }));
  const distritos = [...new Set(t.map((r) => `${r.departamento}|${r.distrito}`))];
  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold">Vacantes propuestas <span className="tag-propuesta ml-2">Propuesta</span></h1>
          <p className="text-sm text-slate-500">Totales nacionales por área y distrito, según la versión vigente de cada CE. Recursos Humanos decide.</p>
        </div>
        <a href="/api/vacantes/totales" className="btn-secondary">Descargar CSV</a>
      </div>
      <div className="grid grid-cols-4 gap-3 md:grid-cols-8">
        {porArea.map((x) => <div key={x.a} className="card py-3"><div className="text-xs text-slate-500">{x.a}</div><div className="text-2xl font-semibold">{x.plazas}</div></div>)}
      </div>
      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead><tr><th>Departamento</th><th>Distrito</th>{AREAS.map((a) => <th key={a} className="text-right">{a}</th>)}<th className="text-right">Total</th></tr></thead>
          <tbody>
            {distritos.map((k) => {
              const [dep, dis] = k.split("|");
              const fs = t.filter((r) => r.departamento === dep && r.distrito === dis);
              return (
                <tr key={k}><td>{dep}</td><td>{dis}</td>
                  {AREAS.map((a) => <td key={a} className="text-right">{fs.filter((r) => r.area === a).reduce((s, r) => s + r.plazas, 0) || ""}</td>)}
                  <td className="text-right font-semibold">{fs.reduce((s, r) => s + r.plazas, 0)}</td></tr>
              );
            })}
            {!distritos.length && <tr><td colSpan={AREAS.length + 3} className="py-8 text-center text-slate-500">Aún no hay propuestas generadas.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
