import { apiUser } from "@/lib/session";
import { ultimaVersion } from "@/lib/versiones";
import { externosDe } from "@/lib/reservas";
import type { DatosVersion } from "@/lib/engine/types";

export const runtime = "nodejs";

/** Disponibilidad entre CE para el editor (se refresca cada 15 s). */
export async function GET(_r: Request, { params }: { params: Promise<{ codigo: string }> }) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { codigo } = await params;
  const v = await ultimaVersion(codigo);
  if (!v) return Response.json([]);
  return Response.json(await externosDe(codigo, (v.datos as DatosVersion).docentes.map((d) => d.id)));
}
