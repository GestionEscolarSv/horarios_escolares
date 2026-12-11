import { apiUser } from "@/lib/session";
import { totalesVacantes } from "@/lib/queries";
import { aCSV } from "@/lib/export/csv";

export const runtime = "nodejs";

export async function GET() {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const t = await totalesVacantes();
  const csv = aCSV({ nombre: "Vacantes", columnas: ["Departamento", "Distrito", "Área", "Jornada", "Plazas", "Horas", "Etiqueta"], filas: t.map((r) => [r.departamento, r.distrito, r.area, r.jornada === "M" ? "Mañana" : "Tarde", r.plazas, r.horas, "Propuesta"]) }, false);
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="Vacantes_propuestas_2027.csv"' } });
}
