"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AREAS, ASIGNATURAS, TIPOLOGIAS, type RulesData, type Asignatura, type Area } from "@/lib/rules/default";

type Nivel = "obligatoria" | "preferente" | "permitida" | "prohibida";

/** HU-14: matriz área × asignatura (Obligatoria, Preferente (peso), Permitida (peso), Prohibida) y horas por tipología. */
export default function ReglasEditor({ inicial }: { inicial: RulesData }) {
  const router = useRouter();
  const [r, setR] = useState<RulesData>(structuredClone(inicial));
  const [msg, setMsg] = useState<{ ok: boolean; m: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const N = (a: Asignatura) => r.nombresAsignatura[a].fase2;
  const cols: (Area | "*")[] = [...AREAS, "*"];

  const nivel = (asig: Asignatura, area: Area | "*"): Nivel => {
    const p = r.matriz[asig].pesos[area];
    if (p === undefined || p <= 0) return "prohibida";
    if (p >= 10 && r.matriz[asig].obligatoria) return "obligatoria";
    return p >= 8 ? "preferente" : "permitida";
  };
  const setPeso = (asig: Asignatura, area: Area | "*", v: string) => {
    setR((x) => {
      const y = structuredClone(x);
      const n = Number(v);
      if (!v || n <= 0) delete y.matriz[asig].pesos[area]; else y.matriz[asig].pesos[area] = n;
      return y;
    });
  };
  const setHoras = (t: string, a: Asignatura, v: string) => setR((x) => { const y = structuredClone(x); const n = Number(v); if (!n) delete y.horas[t as keyof typeof y.horas][a]; else y.horas[t as keyof typeof y.horas][a] = n; return y; });
  const total = (t: string) => Object.values(r.horas[t as keyof typeof r.horas]).reduce((s, h) => s + (h ?? 0), 0);

  const guardar = async () => {
    setGuardando(true);
    const res = await fetch("/api/admin/reglas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(r) });
    const j = await res.json();
    setGuardando(false);
    setMsg(res.ok ? { ok: true, m: `Guardada la versión ${j.version} de reglas` } : { ok: false, m: j.error });
    if (res.ok) router.refresh();
  };
  const COLOR: Record<Nivel, string> = { obligatoria: "bg-mined-100", preferente: "bg-emerald-50", permitida: "bg-amber-50", prohibida: "bg-slate-50 text-slate-400" };

  return (
    <div className="space-y-4">
      <div className="card overflow-x-auto">
        <h2 className="mb-1 font-semibold">Matriz 2026 → 2027 (peso por hora)</h2>
        <p className="mb-2 text-xs text-slate-500">Vacío = prohibida. “*” = cualquier otra área. Colores: <span className="bg-mined-100 px-1">obligatoria</span> <span className="bg-emerald-50 px-1">preferente (≥ 8)</span> <span className="bg-amber-50 px-1">permitida</span>.</p>
        <table className="text-xs">
          <thead><tr><th className="p-1 text-left">Asignatura 2027</th><th className="p-1">Oblig.</th>{cols.map((a) => <th key={a} className="w-12 p-1 text-center">{a}</th>)}</tr></thead>
          <tbody>
            {ASIGNATURAS.map((asig) => (
              <tr key={asig} className="border-t">
                <td className="p-1 font-medium">{N(asig)}</td>
                <td className="p-1 text-center"><input type="checkbox" checked={!!r.matriz[asig].obligatoria} onChange={(e) => setR((x) => { const y = structuredClone(x); y.matriz[asig].obligatoria = e.target.checked; return y; })} /></td>
                {cols.map((a) => (
                  <td key={a} className={`p-0.5 ${COLOR[nivel(asig, a)]}`}>
                    <input aria-label={`${asig} ${a}`} className="w-11 rounded border border-transparent bg-transparent px-1 text-center hover:border-slate-300" value={r.matriz[asig].pesos[a] ?? ""} onChange={(e) => setPeso(asig, a, e.target.value)} inputMode="numeric" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card overflow-x-auto">
        <h2 className="mb-2 font-semibold">Horas semanales por tipología</h2>
        <table className="text-xs">
          <thead><tr><th className="p-1 text-left">Asignatura</th>{TIPOLOGIAS.map((t) => <th key={t} className="w-12 p-1">{t}</th>)}</tr></thead>
          <tbody>
            {ASIGNATURAS.map((a) => (
              <tr key={a} className="border-t"><td className="p-1">{N(a)}</td>
                {TIPOLOGIAS.map((t) => <td key={t} className="p-0.5"><input className="w-11 rounded border px-1 text-center" value={r.horas[t][a] ?? ""} onChange={(e) => setHoras(t, a, e.target.value)} inputMode="numeric" /></td>)}
              </tr>
            ))}
            <tr className="border-t font-semibold"><td className="p-1">Total</td>{TIPOLOGIAS.map((t) => <td key={t} className={`p-1 text-center ${total(t) !== r.limites.horasSeccion ? "text-red-600" : ""}`}>{total(t)}</td>)}</tr>
          </tbody>
        </table>
      </div>

      <div className="card grid gap-3 md:grid-cols-3">
        <h2 className="font-semibold md:col-span-3">Límites y pesos</h2>
        {([
          ["limites", "horasPorJornada", "Máximo de horas por persona y jornada"],
          ["limites", "fase1Dobles", "Fase 1: sueltas + 5 × dobles ≤"],
          ["limites", "maxPorDiaFactor", "Máximo por día = ceil(horas / N), N ="],
          ["pesos", "continuidad", "Continuidad (+ por hora)"],
          ["pesos", "preferenciaLenMat", "Preferencia LEN/MAT (+)"],
          ["pesos", "horarioTipo", "Coincidir con horario tipo (+ por bloque)"],
          ["titular", "pesoTitular2026", "Titular 2026 (peso)"],
          ["titular", "pesoBasico", "Titular: LEN/MAT/CIE/SOC/ART (peso)"],
          ["titular", "pesoRespaldo", "Titular: Inglés/EF (peso)"],
          ["titular", "bonoSeccion", "Bono: ya daba clases en la sección"],
          ["titular", "bonoAulaIntegrada", "Bono: docente a cargo del aula integrada"],
        ] as const).map(([g, k, l]) => (
          <label key={k} className="text-xs">{l}<br />
            <input className="input w-24" inputMode="numeric" value={(r[g] as Record<string, number>)[k]} onChange={(e) => setR((x) => { const y = structuredClone(x); (y[g] as Record<string, number>)[k] = Number(e.target.value); return y; })} />
          </label>
        ))}
        <label className="text-xs">Grado único en centro escolar (hasta)<br /><input className="input w-24" value={r.gradoUnico.centroEscolar[1]} onChange={(e) => setR((x) => ({ ...x, gradoUnico: { ...x.gradoUnico, centroEscolar: [x.gradoUnico.centroEscolar[0], Number(e.target.value)] } }))} /></label>
        <label className="text-xs">Grado único en complejo (hasta)<br /><input className="input w-24" value={r.gradoUnico.complejo[1]} onChange={(e) => setR((x) => ({ ...x, gradoUnico: { ...x.gradoUnico, complejo: [x.gradoUnico.complejo[0], Number(e.target.value)] } }))} /></label>
      </div>

      <div className="flex items-center gap-3">
        <button className="btn-primary" onClick={guardar} disabled={guardando}>Guardar como nueva versión</button>
        <button className="btn-secondary" onClick={() => setR(structuredClone(inicial))}>Descartar cambios</button>
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.m}</span>}
      </div>
    </div>
  );
}
