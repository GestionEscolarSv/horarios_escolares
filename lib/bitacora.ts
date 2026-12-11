import { db } from "@/lib/db";
import { bitacora } from "@/lib/db/schema";

/** 5.8: bitácora de toda escritura y descarga. */
export async function registrar(centro: string, userId: string, accion: string, antes?: unknown, despues?: unknown) {
  await db.insert(bitacora).values({ centro, userId, accion, antes: antes ?? null, despues: despues ?? null });
}
