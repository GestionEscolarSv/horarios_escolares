import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";

export const ALLOWED_DOMAIN = process.env.AUTH_ALLOWED_DOMAIN ?? "edu.gob.sv";
export const SESSION_HOURS = 8;

/** Configuración compatible con Edge (sin base de datos): la usa el middleware. */
export default {
  providers: [
    Google({
      authorization: { params: { hd: ALLOWED_DOMAIN, prompt: "select_account" } },
    }),
  ],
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
