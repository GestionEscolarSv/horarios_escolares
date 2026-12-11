import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { centros } from "@/lib/db/schema";
import { apiUser } from "@/lib/session";
import { ultimaVersion } from "@/lib/versiones";
import { getActiveRules } from "@/lib/rules";
import { candidatosPara } from "@/lib/candidatos";
import type { DatosVersion, Vacante } from "@/lib/engine/types";
import type { Area } from "@/lib/rules/default";

export const runtime = "nodejs";

/**
 * GET /api/ce/[codigo]/candidatos?vacante=ID  (vacante guardada)
 *   o  ?area=LEN&jornada=M&gu=0                 (vacante del editor aún sin guardar)
 * Solo lectura: es información para técnicos y RRHH; no reserva horas.
 */
export async function GET(req: Request, { params }: { params: Promise<{ codigo: string }> }) {
  const a = await apiUser("tecnico", "coordinacion", "admin", "rrhh");
  if ("error" in a) return a.error;
  const { codigo } = await params;
  const sp = new URL(req.url).searchParams;
  const [c] = await db.select().from(centros).where(eq(centros.codigo, codigo));
  if (!c) return Response.json({ error: "CE no encontrado" }, { status: 404 });
  let vac: Vacante | undefined;
  if (sp.get("vacante")) {
    const v = await ultimaVersion(codigo);
    vac = (v?.datos as DatosVersion | undefined)?.vacantes.find((x) => x.id === sp.get("vacante"));
  } else if (sp.get("area") && sp.get("jornada")) {
    vac = { id: "tmp", nombre: sp.get("gu") === "1" ? "Grado único" : "", area: sp.get("area") as Area, jornada: sp.get("jornada") as "M" | "V", tareaIds: [], horas: 0, origen: "sugerida" };
  }
  if (!vac) return Response.json({ error: "Vacante no encontrada" }, { status: 404 });
  const { data: rd } = await getActiveRules();
  return Response.json({ etiqueta: "Propuesta", candidatos: await candidatosPara(codigo, c.distrito, vac, rd) });
}
