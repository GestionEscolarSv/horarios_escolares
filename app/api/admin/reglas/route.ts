import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { rules } from "@/lib/db/schema";
import { apiUser } from "@/lib/session";
import { DEFAULT_RULES, type RulesData } from "@/lib/rules/default";

export const runtime = "nodejs";

/** POST /api/admin/reglas: nueva versión de reglas (HU-14). La anterior queda inactiva. */
export async function POST(req: Request) {
  const a = await apiUser("coordinacion", "admin");
  if ("error" in a) return a.error;
  const data = (await req.json()) as RulesData;
  // validación mínima: cada tipología suma 25 h
  for (const [t, h] of Object.entries(data.horas ?? {})) {
    const total = Object.values(h).reduce((s, x) => s + (Number(x) || 0), 0);
    if (total !== data.limites.horasSeccion) return Response.json({ error: `La tipología ${t} suma ${total} h (debe sumar ${data.limites.horasSeccion})` }, { status: 400 });
  }
  const merged = { ...DEFAULT_RULES, ...data };
  const v = await db.transaction(async (tx) => {
    await tx.update(rules).set({ activa: false }).where(sql`activa`);
    const [r] = await tx.insert(rules).values({ data: merged, activa: true, autorId: a.user.id }).returning({ version: rules.version });
    return r.version;
  });
  return Response.json({ version: v });
}
