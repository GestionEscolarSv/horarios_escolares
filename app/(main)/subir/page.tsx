import { requireRole } from "@/lib/session";
import Subir from "@/components/Subir";

export default async function SubirPage({ searchParams }: { searchParams: Promise<{ ce?: string }> }) {
  await requireRole("tecnico", "coordinacion", "admin");
  const { ce } = await searchParams;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Subir archivo de un CE</h1>
        <p className="text-sm text-slate-500">Planta docente 2026 con el formato del “Consolidado Levantamiento Docentes” (.xlsx, .xls o .csv, hasta 10 MB). Hojas opcionales: Aulas_Integradas y Directivos.</p>
      </div>
      <Subir ceSugerido={ce} />
      <details className="card text-sm">
        <summary className="cursor-pointer font-medium">Columnas esperadas</summary>
        <p className="mt-2 text-slate-600">Obligatorias: CODIGO_CE, NOMBRE_CE, GRADO, OPCIÓN (bachillerato), ESPECIALIZACION (técnico), SECCION, TURNO, ASIGNATURA_REVISADA (o ASIGNATURA_ARCHIVO_ORIGINAL), APELLIDOS, NOMBRES. Recomendada: CORREO (@clases.edu.sv). Opcionales: NIP, TIPO DE CONTRATACION, DUI (solo como llave si no hay correo; se guarda como hash). El teléfono se descarta.</p>
        <a className="mt-2 inline-block text-mined-600 underline" href="/plantilla_ce.csv">Descargar plantilla CSV</a>
      </details>
    </div>
  );
}
