import type { NextAuthConfig } from "next-auth";

export const ALLOWED_DOMAIN = process.env.AUTH_ALLOWED_DOMAIN ?? "edu.gob.sv";
export const SESSION_HOURS = 8;

/**
 * Configuración compatible con Edge (sin base de datos): la usa el middleware.
 * El proveedor de usuario y contraseña (Credentials) se agrega en auth.ts porque consulta la base.
 */
export default {
  providers: [],
  pages: { signIn: "/login", error: "/login" },
  session: { strategy: "jwt", maxAge: SESSION_HOURS * 60 * 60 },
  trustHost: true,
  callbacks: {
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      if (pathname.startsWith("/login")) return true;
      return !!auth?.user;
    },
  },
} satisfies NextAuthConfig;
