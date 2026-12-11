import { after } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { jobs } from "@/lib/db/schema";
import { apiUser } from "@/lib/session";
import { ejecutarJob } from "@/lib/versiones";

export const runtime = "nodejs";
export const maxDuration = 300;

/** GET /api/jobs/[id]: estado, progreso y error (el cliente consulta cada 2 s). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { id } = await params;
  const [j] = await db.select().from(jobs).where(eq(jobs.id, id));
  if (!j) return Response.json({ error: "No encontrado" }, { status: 404 });
  // Si quedó en cola más de 5 min (p. ej. el proceso se reinició), se relanza
  if (j.estado === "queued" && j.createdAt && Date.now() - new Date(j.createdAt).getTime() > 5 * 60_000) after(() => ejecutarJob(j.id, a.user.id));
  return Response.json({ id: j.id, centro: j.centro, estado: j.estado, progreso: j.progreso, error: j.error });
}
