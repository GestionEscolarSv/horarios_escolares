import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { eq, sql } from "drizzle-orm";
import authConfig, { ALLOWED_DOMAIN } from "./auth.config";
import { db } from "@/lib/db";
import { users, type Rol } from "@/lib/db/schema";
import { hashFicticio, verifyPassword } from "@/lib/password";

declare module "next-auth" {
  interface Session {
    user: { id: string; role: Rol; nombreCorto?: string | null } & DefaultSession["user"];
  }
}

function isAllowedEmail(email?: string | null) {
  return !!email && email.toLowerCase().endsWith(`@${ALLOWED_DOMAIN}`);
}

const adminEmails = () =>
  (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

/**
 * HU-01: solo cuentas @edu.gob.sv. Un correo que no está en users entra con rol "lectura".
 * Un usuario inactivo también queda en "lectura".
 */
async function resolveUser(email: string, name?: string | null) {
  const correo = email.toLowerCase();
  let [u] = await db.select().from(users).where(eq(users.email, correo)).limit(1);
  if (!u) {
    [u] = await db.insert(users)
      .values({ email: correo, name: name ?? correo, role: "lectura", activo: true })
      .onConflictDoNothing()
      .returning();
    if (!u) [u] = await db.select().from(users).where(eq(users.email, correo)).limit(1);
  }
  await db.update(users).set({ lastLoginAt: sql`now()` }).where(eq(users.id, u.id));
  let role: Rol = u.activo ? u.role : "lectura";
  if (adminEmails().includes(correo)) role = "admin";
  return { id: u.id, role, nombreCorto: u.nombreCorto, name: u.name };
}

/** "jperez" → "jperez@edu.gob.sv"; un correo completo se deja igual. */
export function correoDeUsuario(usuario: string) {
  const u = usuario.trim().toLowerCase();
  return u.includes("@") ? u : `${u}@${ALLOWED_DOMAIN}`;
}

/** Freno simple contra fuerza bruta: 5 intentos fallidos por usuario cada 15 min (memoria del proceso). */
const VENTANA_MS = 15 * 60 * 1000;
const MAX_FALLOS = 5;
const fallos = new Map<string, { n: number; desde: number }>();
function bloqueado(correo: string) {
  const f = fallos.get(correo);
  if (!f) return false;
  if (Date.now() - f.desde > VENTANA_MS) { fallos.delete(correo); return false; }
  return f.n >= MAX_FALLOS;
}
function anotarFallo(correo: string) {
  const f = fallos.get(correo);
  if (!f || Date.now() - f.desde > VENTANA_MS) fallos.set(correo, { n: 1, desde: Date.now() });
  else f.n++;
}

const credenciales = Credentials({
  id: "credentials",
  name: "Usuario y contraseña",
  credentials: { usuario: { label: "Usuario" }, password: { label: "Contraseña", type: "password" } },
  async authorize(c) {
    const usuario = typeof c?.usuario === "string" ? c.usuario : "";
    const password = typeof c?.password === "string" ? c.password : "";
    if (!usuario || !password || usuario.length > 200 || password.length > 200) return null;
    const correo = correoDeUsuario(usuario);
    if (!isAllowedEmail(correo) || bloqueado(correo)) return null;
    const [u] = await db.select({ id: users.id, email: users.email, name: users.name, passwordHash: users.passwordHash })
      .from(users).where(eq(users.email, correo)).limit(1);
    // Con usuario inexistente o sin contraseña se verifica igual contra un hash ficticio (mismo tiempo de respuesta).
    const ok = await verifyPassword(password, u?.passwordHash ?? (await hashFicticio()));
    if (!u?.passwordHash || !ok) { anotarFallo(correo); return null; }
    fallos.delete(correo);
    return { id: u.id, email: u.email, name: u.name };
  },
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [...authConfig.providers, credenciales],
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ account, profile }) {
      // Usuario y contraseña: authorize() ya validó dominio y contraseña.
      if (account?.provider === "credentials") return true;
      if (account?.provider !== "google") return false;
      // Se verifica el dominio en el callback además del parámetro hd (que el usuario puede alterar).
      const p = profile as { email?: string; email_verified?: boolean; hd?: string } | undefined;
      return !!p?.email_verified && isAllowedEmail(p.email) && (p.hd ?? ALLOWED_DOMAIN) === ALLOWED_DOMAIN;
    },
    async jwt({ token, trigger }) {
      // Se refresca el rol al entrar y cada 10 minutos (por si el admin lo cambia).
      const stale = !token.roleAt || Date.now() - (token.roleAt as number) > 10 * 60 * 1000;
      if (token.email && (trigger === "signIn" || stale)) {
        const u = await resolveUser(token.email, token.name);
        Object.assign(token, { uid: u.id, role: u.role, nombreCorto: u.nombreCorto, name: u.name, roleAt: Date.now() });
      }
      return token;
    },
    async session({ session, token }) {
      session.user.id = token.uid as string;
      session.user.role = (token.role as Rol) ?? "lectura";
      session.user.nombreCorto = token.nombreCorto as string | null;
      return session;
    },
  },
});
