import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { centros } from "@/lib/db/schema";
import { requireUser, puedeEditar, esCoordinacion } from "@/lib/session";
import { tomarLock, horaCorta } from "@/lib/lock";
import { ultimaVersion } from "@/lib/versiones";
import { getActiveRules } from "@/lib/rules";
import { externosDe } from "@/lib/reservas";
import Editor from "@/components/Editor";
import EsperaBloqueo from "@/components/EsperaBloqueo";
import type { DatosVersion } from "@/lib/engine/types";

export const dynamic = "force-dynamic";

/** Guardia de la URL (5.5): toma el bloqueo antes de renderizar; si está ocupado, nunca carga el editor. */
export default async function EditarPage({ params, searchParams }: { params: Promise<{ codigo: string }>; searchParams: Promise<{ esperaba?: string }> }) {
  const user = await requireUser();
  const { codigo } = await params;
  const { esperaba } = await searchParams;
  if (!puedeEditar(user.role)) redirect(`/ce/${codigo}`);
  const [c] = await db.select().from(centros).where(eq(centros.codigo, codigo));
  if (!c) notFound();
  const v = await ultimaVersion(codigo);
  if (!v) redirect(`/subir?ce=${codigo}`);

  const lock = await tomarLock(codigo, user.id);
  if (!lock.ok) {
    const mensaje = lock.motivo === "limite"
      ? "Ya tienes 3 CE abiertos en edición. Termina uno para abrir otro."
      : `${lock.holder?.nombre ?? "Otra persona"} está editando este CE desde las ${lock.holder ? horaCorta(lock.holder.acquiredAt) : "--:--"}. Podrás entrar cuando termine.`;
    return <EsperaBloqueo codigo={codigo} mensaje={mensaje} puedeForzar={esCoordinacion(user.role) && lock.motivo === "ocupado"} />;
  }

  const { data: rd } = await getActiveRules();
  const datos = v.datos as DatosVersion;
  datos.externos = await externosDe(codigo, datos.docentes.map((d) => d.id));
  return (
    <div>
      <h1 className="mb-2 text-lg font-semibold">Editar · CE {c.codigo} · {c.nombre}</h1>
      <Editor codigo={codigo} datos={datos} rules={rd} version={{ numero: v.numero, estado: v.estado }} modo="editar" token={lock.token} esperaba={esperaba === "1"} />
    </div>
  );
}
