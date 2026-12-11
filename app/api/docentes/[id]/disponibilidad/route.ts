import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { reservas, users } from "@/lib/db/schema";
import { apiUser } from "@/lib/session";

export const runtime = "nodejs";

/** GET /api/docentes/[id]/disponibilidad: bloques ocupados y horas por jornada en todos los CE (HU-07). */
export async function GET(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await apiUser("tecnico", "coordinacion", "admin");
  if ("error" in a) return a.error;
  const id = decodeURIComponent((await params).id);
  const r = await db.select({ jornada: reservas.jornada, dia: reservas.dia, bloque: reservas.bloque, centro: reservas.centro, seccionId: reservas.seccionId, asignatura: reservas.asignatura, usuario: users.nombreCorto })
    .from(reservas).leftJoin(users, eq(users.id, reservas.userId)).where(eq(reservas.docenteId, id));
  return Response.json({ horas: { M: r.filter((x) => x.jornada === "M").length, V: r.filter((x) => x.jornada === "V").length }, bloques: r });
}
