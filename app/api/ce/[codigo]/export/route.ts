import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { centros } from "@/lib/db/schema";
import { apiUser } from "@/lib/session";
import { ultimaVersion, versionPorNumero } from "@/lib/versiones";
import { getActiveRules } from "@/lib/rules";
import { construirHojas, nombreArchivo } from "@/lib/export/tablas";
import { aExcel } from "@/lib/export/xlsx";
import { aCSV, aZip } from "@/lib/export/csv";
import { aPDF } from "@/lib/export/pdf";
import { candidatosPara, type Candidato } from "@/lib/candidatos";
import { registrar } from "@/lib/bitacora";
import type { DatosVersion, Indicadores } from "@/lib/engine/types";

export const runtime = "nodejs";
export const maxDuration = 60;

/** GET /api/ce/[codigo]/export?formato=pdf|xlsx|csv&version=N[&hoja=Vacantes] */
export async function GET(req: Request, { params }: { params: Promise<{ codigo: string }> }) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { codigo } = await params;
  const u = new URL(req.url);
  const formato = u.searchParams.get("formato") ?? "xlsx";
  const n = u.searchParams.get("version");
  const v = n ? await versionPorNumero(codigo, Number(n)) : await ultimaVersion(codigo);
  if (!v) return Response.json({ error: "No hay versiones de este CE" }, { status: 404 });
  const [c] = await db.select().from(centros).where(eq(centros.codigo, codigo));
  const d = v.datos as DatosVersion;
  const ind = v.indicadores as Indicadores;
  const { data: rd } = await getActiveRules();
  const borrador = v.estado !== "lista";

  await registrar(codigo, a.user.id, `descargar_${formato}`, null, { version: v.numero });

  if (formato === "pdf") {
    const buf = await aPDF({ d, ind, rd, version: v.numero, borrador });
    return new Response(new Uint8Array(buf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${nombreArchivo(d, v.numero, "pdf")}"` } });
  }

  const cand: Record<string, Candidato[]> = {};
  if (c) for (const vac of d.vacantes.slice(0, 40)) cand[vac.id] = await candidatosPara(codigo, c.distrito, vac, rd, 10);
  const hojas = construirHojas(d, ind, rd, { version: v.numero, estado: v.estado }, cand);

  if (formato === "csv") {
    const hoja = u.searchParams.get("hoja");
    if (hoja) {
      const h = hojas.find((x) => x.nombre.toLowerCase() === hoja.toLowerCase());
      if (!h) return Response.json({ error: "Hoja no encontrada" }, { status: 404 });
      return new Response(aCSV(h, borrador), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${nombreArchivo(d, v.numero, `${h.nombre}.csv`)}"` } });
    }
    const zip = await aZip(hojas, borrador, nombreArchivo(d, v.numero, "").replace(/\.$/, ""));
    return new Response(new Uint8Array(zip), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${nombreArchivo(d, v.numero, "zip")}"` } });
  }
  const xlsx = await aExcel(hojas, borrador);
  return new Response(new Uint8Array(xlsx), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${nombreArchivo(d, v.numero, "xlsx")}"` } });
}
