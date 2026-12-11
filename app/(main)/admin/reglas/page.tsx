import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { rules, users } from "@/lib/db/schema";
import { requireRole } from "@/lib/session";
import { getActiveRules } from "@/lib/rules";
import ReglasEditor from "@/components/admin/ReglasEditor";

export const dynamic = "force-dynamic";

export default async function Reglas() {
  await requireRole("admin", "coordinacion");
  const { version, data } = await getActiveRules();
  const historial = await db.select({ version: rules.version, activa: rules.activa, createdAt: rules.createdAt, autor: users.nombreCorto })
    .from(rules).leftJoin(users, eq(users.id, rules.autorId)).orderBy(desc(rules.version)).limit(20);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Tabla de reglas · versión {version}</h1>
        <p className="text-sm text-slate-500">Cada cambio crea una versión nueva. Las propuestas guardan con qué versión se generaron. Para aplicar reglas nuevas a un CE, vuelve a procesarlo (se conservan los cambios fijados).</p>
      </div>
      <ReglasEditor inicial={data} />
      <div className="card">
        <h2 className="mb-2 font-semibold">Historial</h2>
        <ul className="text-sm">{historial.map((h) => <li key={h.version}>v{h.version} · {h.createdAt?.toLocaleString("es-SV", { timeZone: "America/El_Salvador" })} · {h.autor ?? "sistema"} {h.activa && <span className="badge bg-emerald-100 text-emerald-800">vigente</span>}</li>)}</ul>
      </div>
    </div>
  );
}
