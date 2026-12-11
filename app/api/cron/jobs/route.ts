import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { jobs } from "@/lib/db/schema";
import { ejecutarJob } from "@/lib/versiones";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Tarea programada diaria (5.3), 02:00 hora de El Salvador por el límite del plan Hobby de Vercel:
 * relanza los trabajos queued con más de 5 min y marca como error los running con más de 6 min.
 * Es respaldo: la consulta /api/jobs/[id] ya hace lo mismo con cada trabajo que se está mirando.
 * Protegida con CRON_SECRET (Vercel Cron) o SOLVER_SECRET (Authorization: Bearer).
 */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  const ok = [process.env.CRON_SECRET, process.env.SOLVER_SECRET].filter(Boolean).some((s) => auth === `Bearer ${s}`);
  if (!ok) return new Response("No autorizado", { status: 401 });
  await db.update(jobs).set({ estado: "error", error: "Tiempo agotado (más de 6 min)", finishedAt: sql`now()` })
    .where(and(eq(jobs.estado, "running"), lt(jobs.startedAt, sql`now() - interval '6 minutes'`)));
  const viejos = await db.select().from(jobs).where(and(eq(jobs.estado, "queued"), lt(jobs.createdAt, sql`now() - interval '5 minutes'`)));
  const [sistema] = await db.execute(sql`SELECT id FROM users WHERE role = 'admin' ORDER BY created_at LIMIT 1`).then((r) => (r as unknown as { rows: { id: string }[] }).rows);
  for (const j of viejos) await ejecutarJob(j.id, sistema?.id);
  return Response.json({ relanzados: viejos.length });
}
