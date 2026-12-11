import { after } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { centros, jobs, uploads } from "@/lib/db/schema";
import { apiUser } from "@/lib/session";
import { getActiveRules } from "@/lib/rules";
import { ejecutarJob } from "@/lib/versiones";

export const runtime = "nodejs";
export const maxDuration = 300;

/** POST /api/uploads/[id]/procesar → crea el job (queued) y lanza el motor sin esperar. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await apiUser("tecnico", "coordinacion", "admin");
  if ("error" in a) return a.error;
  const { id } = await params;
  const [u] = await db.select().from(uploads).where(eq(uploads.id, id));
  if (!u) return Response.json({ error: "Carga no encontrada" }, { status: 404 });
  const { version } = await getActiveRules();
  const [job] = await db.insert(jobs).values({ centro: u.centro, uploadId: u.id, estado: "queued", rulesVersion: version }).returning();
  await db.update(centros).set({ estado: "procesando", updatedAt: sql`now()` }).where(eq(centros.codigo, u.centro));
  after(() => ejecutarJob(job.id, a.user.id));
  return Response.json({ jobId: job.id });
}
