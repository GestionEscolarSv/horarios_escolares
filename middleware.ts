import NextAuth from "next-auth";
import authConfig from "./auth.config";

// 5.8: toda ruta, salvo /login, exige sesión.
export const { auth: middleware } = NextAuth(authConfig);

export const config = {
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico|login).*)"],
};
