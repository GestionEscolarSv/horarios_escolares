import NextAuth, { type DefaultSession } from "next-auth";
import { eq, sql } from "drizzle-orm";
import authConfig, { ALLOWED_DOMAIN } from "./auth.config";
import { db } from "@/lib/db";
import { users, type Rol } from "@/lib/db/schema";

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

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ account, profile }) {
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
