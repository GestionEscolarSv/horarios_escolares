import { redirect } from "next/navigation";
import { auth } from "@/auth";
import type { Rol } from "@/lib/db/schema";

export async function requireUser() {
  const s = await auth();
  if (!s?.user?.id) redirect("/login");
  return s.user;
}

/** Revisa el rol en Server Components / Server Actions (5.8). */
export async function requireRole(...roles: Rol[]) {
  const u = await requireUser();
  if (!roles.includes(u.role)) redirect("/sin-permiso");
  return u;
}

/** Para Route Handlers: devuelve el usuario o una respuesta de error. */
export async function apiUser(...roles: Rol[]) {
  const s = await auth();
  if (!s?.user?.id) return { error: Response.json({ error: "No autenticado" }, { status: 401 }) } as const;
  if (roles.length && !roles.includes(s.user.role))
    return { error: Response.json({ error: "Sin permiso" }, { status: 403 }) } as const;
  return { user: s.user } as const;
}

export const puedeEditar = (r: Rol) => r === "tecnico" || r === "coordinacion" || r === "admin";
export const esCoordinacion = (r: Rol) => r === "coordinacion" || r === "admin";
