export const ESTADO_LABEL: Record<string, { t: string; c: string }> = {
  sin_archivo: { t: "Sin archivo", c: "bg-slate-100 text-slate-600" },
  procesando: { t: "Procesando", c: "bg-blue-100 text-blue-700" },
  borrador: { t: "Borrador", c: "bg-amber-100 text-amber-800" },
  lista: { t: "Lista", c: "bg-emerald-100 text-emerald-800" },
};

export function EstadoBadge({ estado }: { estado: string }) {
  const e = ESTADO_LABEL[estado] ?? { t: estado, c: "bg-slate-100" };
  return <span className={`badge ${e.c}`}>{e.t}</span>;
}

export function Kpi({ label, value, tone }: { label: string; value: string | number; tone?: "warn" | "bad" | "ok" }) {
  const c = tone === "bad" ? "text-red-700" : tone === "warn" ? "text-amber-700" : tone === "ok" ? "text-emerald-700" : "text-slate-900";
  return (
    <div className="card py-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-2xl font-semibold ${c}`}>{value}</div>
    </div>
  );
}
