import { apiUser, esCoordinacion, puedeEditar } from "@/lib/session";
import { tomarLock, verLock, renovarLock, liberarLock, horaCorta } from "@/lib/lock";
import { registrar } from "@/lib/bitacora";

export const runtime = "nodejs";
type P = { params: Promise<{ codigo: string }> };

/** GET: estado del bloqueo (la pantalla de espera consulta cada 10 s). */
export async function GET(_r: Request, { params }: P) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { codigo } = await params;
  const l = await verLock(codigo);
  return Response.json(l ? { bloqueado: true, propio: l.userId === a.user.id, nombre: l.nombre, desde: horaCorta(l.acquiredAt) } : { bloqueado: false });
}

/** POST: tomar el bloqueo. Con ?release=1 libera (para navigator.sendBeacon en pagehide). */
export async function POST(req: Request, { params }: P) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { codigo } = await params;
  const url = new URL(req.url);
  if (url.searchParams.get("release") === "1") {
    const body = await req.text();
    const token = (() => { try { return JSON.parse(body).token as string; } catch { return body; } })();
    await liberarLock(codigo, token);
    return new Response(null, { status: 204 });
  }
  if (!puedeEditar(a.user.role)) return Response.json({ error: "Sin permiso para editar" }, { status: 403 });
  const r = await tomarLock(codigo, a.user.id);
  if (r.ok) return Response.json({ token: r.token });
  if (r.motivo === "limite") return Response.json({ error: "Ya tienes 3 CE abiertos en edición. Termina uno para abrir otro." }, { status: 429 });
  return Response.json(
    { error: `${r.holder?.nombre ?? "Otra persona"} está editando este CE desde las ${r.holder ? horaCorta(r.holder.acquiredAt) : "--:--"}. Podrás entrar cuando termine.`, nombre: r.holder?.nombre, desde: r.holder ? horaCorta(r.holder.acquiredAt) : null },
    { status: 423 },
  );
}

/** PATCH: latido cada 30 s. */
export async function PATCH(req: Request, { params }: P) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { codigo } = await params;
  const { token } = await req.json();
  const ok = await renovarLock(codigo, token);
  return ok ? Response.json({ ok }) : Response.json({ error: "Perdiste el bloqueo de este CE" }, { status: 409 });
}

/** DELETE: liberar (token) o forzar (?force=1, solo coordinación; queda en la bitácora). */
export async function DELETE(req: Request, { params }: P) {
  const a = await apiUser();
  if ("error" in a) return a.error;
  const { codigo } = await params;
  const force = new URL(req.url).searchParams.get("force") === "1";
  if (force) {
    if (!esCoordinacion(a.user.role)) return Response.json({ error: "Solo coordinación puede forzar la liberación" }, { status: 403 });
    const antes = await verLock(codigo);
    await liberarLock(codigo, null, true);
    await registrar(codigo, a.user.id, "forzar_liberacion", antes ? { usuario: antes.nombre, desde: antes.acquiredAt } : null, null);
    return Response.json({ ok: true });
  }
  const { token } = await req.json().catch(() => ({ token: null }));
  await liberarLock(codigo, token);
  return Response.json({ ok: true });
}
