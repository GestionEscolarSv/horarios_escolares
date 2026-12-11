import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { centros, jobs, planta2026, uploads, versiones, docentes as docentesT, docenteCentro } from "@/lib/db/schema";
import { generar, type FilaMotor } from "@/lib/engine/motor";
import type { DatosVersion, Indicadores, Tarea, Celda } from "@/lib/engine/types";
import { getActiveRules } from "@/lib/rules";
import { calcularIndicadores } from "@/lib/validate";
import { externosDe, sincronizarReservas } from "@/lib/reservas";
import { registrar } from "@/lib/bitacora";

export async function ultimaVersion(centro: string) {
  const [v] = await db.select().from(versiones).where(eq(versiones.centro, centro)).orderBy(desc(versiones.numero)).limit(1);
  return v ?? null;
}

export async function versionPorNumero(centro: string, numero: number) {
  const [v] = await db.select().from(versiones).where(and(eq(versiones.centro, centro), eq(versiones.numero, numero))).limit(1);
  return v ?? null;
}

/** Crea una versión nueva (estado borrador o lista). Las versiones "lista" son inmutables. */
export async function crearVersion(centro: string, datos: DatosVersion, indicadores: Indicadores, estado: "borrador" | "lista", rulesVersion: number, autorId: string) {
  const ultima = await ultimaVersion(centro);
  const numero = (ultima?.numero ?? 0) + 1;
  const [v] = await db.insert(versiones).values({ centro, numero, estado, rulesVersion, datos, indicadores, autorId }).returning();
  await db.update(centros).set({ versionActualId: v.id, estado: estado === "lista" ? "lista" : "borrador", updatedAt: sql`now()` }).where(eq(centros.codigo, centro));
  return v;
}

/** Autoguardado: actualiza el borrador vigente o crea uno si la última versión ya está lista. */
export async function guardarBorradorVersion(centro: string, datos: DatosVersion, indicadores: Indicadores, rulesVersion: number, autorId: string) {
  const ultima = await ultimaVersion(centro);
  if (ultima && ultima.estado === "borrador") {
    await db.update(versiones).set({ datos, indicadores, autorId }).where(eq(versiones.id, ultima.id));
    await db.update(centros).set({ estado: "borrador", versionActualId: ultima.id, updatedAt: sql`now()` }).where(eq(centros.codigo, centro));
    return { ...ultima, datos, indicadores };
  }
  return crearVersion(centro, datos, indicadores, "borrador", rulesVersion, autorId);
}

const aFila = (r: typeof planta2026.$inferSelect, nombres: Map<string, { nombre: string; nip: string | null }>): FilaMotor => ({
  centro: r.centro, docenteId: r.docenteId, nombre: nombres.get(r.docenteId)?.nombre ?? r.docenteId, nip: nombres.get(r.docenteId)?.nip ?? null,
  turno: r.turno as FilaMotor["turno"], grado: r.grado, opcion: r.opcion ?? "-", especializacion: r.especializacion ?? "-", seccion: r.seccion, asignatura: r.asignatura,
});

/** Ejecuta el motor para un trabajo (3.x). Se llama en segundo plano tras crear el job. */
export async function ejecutarJob(jobId: string, userId: string) {
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
  if (!job || job.estado === "done") return;
  try {
    await db.update(jobs).set({ estado: "running", startedAt: sql`now()`, progreso: 5 }).where(eq(jobs.id, jobId));
    const [centro] = await db.select().from(centros).where(eq(centros.codigo, job.centro));
    if (!centro) throw new Error(`El CE ${job.centro} no existe en el catálogo`);
    const [upload] = job.uploadId ? await db.select().from(uploads).where(eq(uploads.id, job.uploadId)) : [];
    const { version: rulesVersion, data: rd } = await getActiveRules();

    const propias = await db.select().from(planta2026).where(eq(planta2026.centro, centro.codigo));
    if (!propias.length) throw new Error("No hay planta docente cargada para este CE");
    const ids = [...new Set(propias.map((r) => r.docenteId))];
    const historial = await db.select().from(planta2026).where(and(inArray(planta2026.docenteId, ids), ne(planta2026.centro, centro.codigo)));
    const nombres = new Map((await db.select({ id: docentesT.id, nombre: docentesT.nombre, nip: docentesT.nip }).from(docentesT).where(inArray(docentesT.id, ids))).map((d) => [d.id, d]));
    const externos = await externosDe(centro.codigo, ids);
    await db.update(jobs).set({ progreso: 25 }).where(eq(jobs.id, jobId));

    // Regenerar conserva los cambios manuales fijados (8.1)
    const previa = await ultimaVersion(centro.codigo);
    const fijados = previa ? { tareas: (previa.datos as DatosVersion).tareas.filter((t: Tarea) => t.fijado), plan: (previa.datos as DatosVersion).plan.filter((c: Celda) => c.fijado) } : undefined;
    const extras = (upload?.extras ?? {}) as { aulas?: []; directivos?: [] };

    const { datos, plazasSinReorganizar } = generar({
      centro: { codigo: centro.codigo, nombre: centro.nombre, fase: centro.fase, tipo: centro.tipo, grupo: centro.grupo, distrito: centro.distrito },
      filas: propias.map((r) => aFila(r, nombres)), historial: historial.map((r) => aFila(r, nombres)),
      externos, aulas: extras.aulas ?? [], directivos: extras.directivos ?? [], fijados, rules: rd,
    });
    if (centro.faseAlerta) datos.alertas.push({ tipo: "Fase", mensaje: "El CE no tiene fase en el catálogo: se usa Fase 2" });
    await db.update(jobs).set({ progreso: 75 }).where(eq(jobs.id, jobId));

    // Reservar bloques globales; si otro CE ganó un bloque mientras tanto, la tarea queda pendiente
    const conflictos = await sincronizarReservas(datos, userId);
    if (conflictos.length) {
      const sec = new Map(datos.secciones.map((s) => [s.id, s]));
      for (const c of conflictos) {
        for (const t of datos.tareas) {
          if (t.docenteId !== c.docenteId || sec.get(t.seccionId)?.jornada !== c.jornada) continue;
          if (datos.plan.some((p) => p.tareaId === t.id && p.dia === c.dia && p.bloque === c.bloque)) t.docenteId = null;
        }
        datos.alertas.push({ tipo: "Choque", mensaje: c.mensaje });
      }
      await sincronizarReservas(datos, userId);
    }

    const indicadores = calcularIndicadores(datos, rd, plazasSinReorganizar);
    const v = await crearVersion(centro.codigo, datos, indicadores, "borrador", rulesVersion, userId);
    await db.update(jobs).set({ estado: "done", progreso: 100, finishedAt: sql`now()` }).where(eq(jobs.id, jobId));
    await registrar(centro.codigo, userId, "generar_propuesta", null, { version: v.numero, indicadores });
  } catch (e) {
    await db.update(jobs).set({ estado: "error", error: (e as Error).message, finishedAt: sql`now()` }).where(eq(jobs.id, jobId));
    await db.update(centros).set({ estado: "borrador" }).where(and(eq(centros.codigo, job.centro), eq(centros.estado, "procesando")));
    const prev = await ultimaVersion(job.centro);
    if (!prev) await db.update(centros).set({ estado: "sin_archivo" }).where(eq(centros.codigo, job.centro));
  }
}

/** Guarda la planta 2026 normalizada de un CE (reemplaza la carga anterior) y su relación docente-centro. */
export async function guardarPlanta(
  uploadId: string, centro: string,
  filas: { docenteId: string; nombre: string; nip: string | null; turno: string; grado: number; opcion: string; especializacion: string; seccion: string; asignatura: string; area: string }[],
) {
  await db.transaction(async (tx) => {
    await tx.delete(planta2026).where(eq(planta2026.centro, centro));
    for (let i = 0; i < filas.length; i += 500)
      await tx.insert(planta2026).values(filas.slice(i, i + 500).map((f) => ({ uploadId, centro, docenteId: f.docenteId, turno: f.turno, grado: f.grado, opcion: f.opcion, especializacion: f.especializacion, seccion: f.seccion, asignatura: f.asignatura, area: f.area })));

    // docentes (áreas en todos sus CE se recalculan desde planta_2026)
    const porDoc = new Map<string, { nombre: string; nip: string | null }>();
    for (const f of filas) if (!porDoc.has(f.docenteId)) porDoc.set(f.docenteId, { nombre: f.nombre, nip: f.nip });
    for (const [id, d] of porDoc) {
      await tx.insert(docentesT).values({ id, nombre: d.nombre, nip: d.nip, areas2026: [] }).onConflictDoUpdate({ target: docentesT.id, set: { nombre: d.nombre, nip: d.nip ?? sql`docentes.nip` } });
    }
    await tx.execute(sql`
      UPDATE docentes d SET areas_2026 = sub.areas, titular_2026 = sub.titular
      FROM (
        SELECT docente_id, array_agg(DISTINCT area) AS areas,
          bool_or(lm.n = 2) AS titular
        FROM planta_2026 p
        LEFT JOIN LATERAL (
          SELECT count(DISTINCT area) AS n FROM planta_2026 q
          WHERE q.docente_id = p.docente_id AND q.centro = p.centro AND q.turno = p.turno AND q.grado = p.grado AND q.seccion = p.seccion AND q.area IN ('LEN','MAT')
        ) lm ON true
        WHERE docente_id IN (SELECT DISTINCT docente_id FROM planta_2026 WHERE centro = ${centro})
        GROUP BY docente_id
      ) sub WHERE d.id = sub.docente_id`);

    await tx.delete(docenteCentro).where(eq(docenteCentro.centro, centro));
    const turnos = new Map<string, number>();
    for (const f of filas) turnos.set(`${f.docenteId}|${f.turno}`, (turnos.get(`${f.docenteId}|${f.turno}`) ?? 0) + 1);
    const total = new Map<string, number>();
    for (const f of filas) total.set(f.docenteId, (total.get(f.docenteId) ?? 0) + 1);
    const vals = [...turnos].map(([k, n]) => { const [docenteId, turno2026] = k.split("|"); return { docenteId, centro, turno2026, share: n / total.get(docenteId)! }; });
    for (let i = 0; i < vals.length; i += 500) await tx.insert(docenteCentro).values(vals.slice(i, i + 500));
  });
}
