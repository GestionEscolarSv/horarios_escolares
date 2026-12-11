import { inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { centros, uploads } from "@/lib/db/schema";
import { apiUser } from "@/lib/session";
import { leerArchivo, MAX_BYTES } from "@/lib/import/planta";
import { guardarPlanta, ultimaVersion } from "@/lib/versiones";
import { getActiveRules, areaDe } from "@/lib/rules";
import { registrar } from "@/lib/bitacora";

export const runtime = "nodejs";

/**
 * POST /api/uploads (multipart: file, centros?=codigo,codigo)
 * Valida el archivo. Si no hay errores que bloqueen y se indican los CE a procesar (o solo hay uno),
 * guarda la carga y devuelve uploadId por CE.
 */
export async function POST(req: Request) {
  const a = await apiUser("tecnico", "coordinacion", "admin");
  if ("error" in a) return a.error;
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Falta el archivo" }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ problemas: [{ severidad: "error", tipo: "Archivo", mensaje: "El archivo supera 10 MB" }] }, { status: 413 });
  const buf = new Uint8Array(await file.arrayBuffer());
  const r = leerArchivo(file.name, buf);

  // CE deben existir en el catálogo
  const codigos = r.centros.map((c) => c.codigo);
  const existentes = codigos.length ? await db.select({ codigo: centros.codigo, nombre: centros.nombre }).from(centros).where(inArray(centros.codigo, codigos)) : [];
  const okSet = new Set(existentes.map((c) => c.codigo));
  for (const c of r.centros.filter((x) => !okSet.has(x.codigo)))
    r.problemas.push({ severidad: "error", tipo: "CE", mensaje: `El CE ${c.codigo} (${c.nombre}) no existe en el catálogo de centros` });

  const detectados = await Promise.all(r.centros.map(async (c) => {
    const v = okSet.has(c.codigo) ? await ultimaVersion(c.codigo) : null;
    return { ...c, nombreCatalogo: existentes.find((e) => e.codigo === c.codigo)?.nombre ?? null, versionExistente: v?.numero ?? null };
  }));
  const bloquea = r.problemas.some((p) => p.severidad === "error" && p.tipo !== "CE");
  const elegidos = String(form.get("centros") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const confirmar = form.get("confirmar") === "1";

  if (bloquea || !confirmar) {
    return Response.json({ problemas: r.problemas, centros: detectados, filas: r.filas.length, aulas: r.aulas.length, directivos: r.directivos.length });
  }

  const aGuardar = (elegidos.length ? elegidos : codigos).filter((c) => okSet.has(c));
  if (codigos.length > 1 && !elegidos.length) return Response.json({ error: "El archivo trae varios CE: elige cuáles procesar", centros: detectados }, { status: 400 });
  const { data: rd } = await getActiveRules();
  const original = Buffer.from(buf).toString("base64");
  const creados = [];
  for (const codigo of aGuardar) {
    const filas = r.filas.filter((f) => f.codigoCe === codigo);
    const errores = r.problemas.filter((p) => !p.fila || filas.some((f) => f.fila === p.fila) || p.tipo !== "Fila");
    const [u] = await db.insert(uploads).values({
      centro: codigo, nombreArchivo: file.name, blobUrl: "db://uploads", original, filas: filas.length, errores,
      extras: { aulas: r.aulas, directivos: r.directivos }, userId: a.user.id,
    }).returning({ id: uploads.id });
    await guardarPlanta(u.id, codigo, filas.map((f) => ({ ...f, area: areaDe(f.asignatura, rd) })));
    await registrar(codigo, a.user.id, "subir_archivo", null, { archivo: file.name, filas: filas.length });
    creados.push({ uploadId: u.id, centro: codigo, filas: filas.length });
  }
  return Response.json({ uploads: creados, problemas: r.problemas, centros: detectados });
}
