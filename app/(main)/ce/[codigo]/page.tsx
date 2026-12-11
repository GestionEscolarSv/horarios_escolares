import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { centros, users, jobs } from "@/lib/db/schema";
import { desc } from "drizzle-orm";
import { requireUser, puedeEditar } from "@/lib/session";
import { ultimaVersion } from "@/lib/versiones";
import { getActiveRules } from "@/lib/rules";
import { verLock, horaCorta } from "@/lib/lock";
import { externosDe } from "@/lib/reservas";
import Editor from "@/components/Editor";
import { EstadoBadge } from "@/components/ui";
import type { DatosVersion } from "@/lib/engine/types";

export const dynamic = "force-dynamic";

export default async function VerCE({ params }: { params: Promise<{ codigo: string }> }) {
  const user = await requireUser();
  const { codigo } = await params;
  const [c] = await db.select().from(centros).where(eq(centros.codigo, codigo));
  if (!c) notFound();
  const [tec] = c.tecnicoId ? await db.select().from(users).where(eq(users.id, c.tecnicoId)) : [];
  const v = await ultimaVersion(codigo);
  const lock = await verLock(codigo);
  const [job] = await db.select().from(jobs).where(eq(jobs.centro, codigo)).orderBy(desc(jobs.createdAt)).limit(1);
  const { data: rd } = await getActiveRules();
  let datos: DatosVersion | null = null;
  if (v) { datos = v.datos as DatosVersion; datos.externos = await externosDe(codigo, datos.docentes.map((d) => d.id)); }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/ce" className="text-xs text-mined-600 hover:underline">← Tablero</Link>
          <h1 className="text-xl font-semibold">CE {c.codigo} · {c.nombre}</h1>
          <p className="text-sm text-slate-500">
            {c.tipo} · Grupo {c.grupo ?? "—"} · Fase {c.fase}{c.faseAlerta ? " (sin dato: Fase 2)" : ""} · {c.departamento} / {c.municipio} / Distrito {c.distrito} · Turno {c.turno?.toLowerCase() ?? "—"}
          </p>
          <p className="text-sm text-slate-500">Técnico: {tec?.nombreCorto ?? tec?.name ?? c.tecnicoNombre ?? "sin asignar"} · Matrícula {c.matricula ?? "—"} · {c.secciones ?? "—"} secciones · {c.docentesNum ?? "—"} docentes</p>
          <div className="mt-2 flex items-center gap-2"><EstadoBadge estado={c.estado} />{v && <span className="text-xs text-slate-500">Versión {v.numero}</span>}
            {lock && <span className="badge bg-blue-50 text-blue-700">En edición por {lock.nombre} desde las {horaCorta(lock.acquiredAt)}</span>}
            {job?.estado === "error" && <span className="badge bg-red-100 text-red-700">Último procesamiento con error: {job.error}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {puedeEditar(user.role) && v && <Link href={`/ce/${codigo}/editar`} className="btn-primary">Editar propuesta</Link>}
          {puedeEditar(user.role) && <Link href={`/subir?ce=${codigo}`} className="btn-secondary">{v ? "Subir nuevo archivo" : "Subir archivo"}</Link>}
          {v && <Link href={`/ce/${codigo}/versiones`} className="btn-secondary">Versiones e historial</Link>}
          {v && (
            <div className="flex gap-1">
              <a className="btn-secondary" href={`/api/ce/${codigo}/export?formato=pdf`}>PDF</a>
              <a className="btn-secondary" href={`/api/ce/${codigo}/export?formato=xlsx`}>Excel</a>
              <a className="btn-secondary" href={`/api/ce/${codigo}/export?formato=csv`}>CSV</a>
            </div>
          )}
        </div>
      </div>
      {v && v.estado !== "lista" && <p className="text-xs text-amber-700">Los exportes de un borrador llevan la marca de agua “BORRADOR”.</p>}
      {datos ? (
        <Editor codigo={codigo} datos={datos} rules={rd} version={{ numero: v!.numero, estado: v!.estado }} modo="ver" />
      ) : (
        <div className="card py-10 text-center text-slate-500">Este CE aún no tiene propuesta. {puedeEditar(user.role) && <Link className="text-mined-600 underline" href={`/subir?ce=${codigo}`}>Sube su archivo</Link>}</div>
      )}
    </div>
  );
}
