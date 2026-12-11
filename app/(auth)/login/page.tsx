import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { auth, signIn } from "@/auth";
import { ALLOWED_DOMAIN, GOOGLE_ACTIVO } from "@/auth.config";

const ERRORES: Record<string, string> = {
  CredentialsSignin: "Usuario o contraseña incorrectos. Tras 5 intentos fallidos se bloquea el usuario 15 minutos.",
  AccessDenied: `Acceso denegado. Solo se aceptan cuentas institucionales @${ALLOWED_DOMAIN}.`,
  Configuration: "Error de configuración del inicio de sesión. Contacta al administrador.",
  Default: "No se pudo iniciar sesión. Intenta de nuevo.",
};

/** Solo rutas internas ("/ce", no "//otro-sitio" ni "https://…"). */
function destinoSeguro(url?: string) {
  return url && url.startsWith("/") && !url.startsWith("//") && !url.startsWith("/\\") ? url : "/ce";
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; callbackUrl?: string }> }) {
  const { error, callbackUrl } = await searchParams;
  const destino = destinoSeguro(callbackUrl);
  const session = await auth();
  if (session?.user && !error) redirect(destino);

  async function entrar(fd: FormData) {
    "use server";
    try {
      await signIn("credentials", { usuario: String(fd.get("usuario") ?? ""), password: String(fd.get("password") ?? ""), redirectTo: destino });
    } catch (e) {
      // signIn redirige lanzando NEXT_REDIRECT: solo se atrapan los errores de Auth.js
      if (e instanceof AuthError) {
        const tipo = e.type === "CredentialsSignin" || e.type === "CallbackRouteError" ? "CredentialsSignin" : e.type;
        redirect(`/login?error=${encodeURIComponent(tipo)}&callbackUrl=${encodeURIComponent(destino)}`);
      }
      throw e;
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-mined-900 to-mined-600 p-6">
      <div className="w-full max-w-md rounded-xl bg-white p-8 shadow-xl">
        <p className="text-xs font-semibold uppercase tracking-widest text-mined-600">Modernización Educativa</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Generador de Horarios 2027</h1>
        <p className="mt-1 text-sm text-slate-500">Coordinación de Gestión Escolar</p>

        {error && (
          <div role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {ERRORES[error] ?? ERRORES.Default}
          </div>
        )}

        <form className="mt-8 space-y-4" action={entrar}>
          <label className="block text-sm font-medium text-slate-700">
            Usuario
            <input
              name="usuario" required autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={200}
              placeholder={`nombre o nombre@${ALLOWED_DOMAIN}`}
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 shadow-sm focus:border-mined-600 focus:outline-none focus:ring-1 focus:ring-mined-600"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Contraseña
            <input
              name="password" type="password" required autoComplete="current-password" maxLength={200}
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 shadow-sm focus:border-mined-600 focus:outline-none focus:ring-1 focus:ring-mined-600"
            />
          </label>
          <button type="submit" className="w-full rounded-md bg-mined-700 px-4 py-2.5 font-medium text-white shadow-sm hover:bg-mined-600">
            Entrar
          </button>
        </form>

        {GOOGLE_ACTIVO && (
          <form
            className="mt-3"
            action={async () => {
              "use server";
              await signIn("google", { redirectTo: destino });
            }}
          >
            <button type="submit" className="w-full rounded-md border border-slate-300 bg-white px-4 py-2.5 font-medium text-slate-700 shadow-sm hover:bg-slate-50">
              Entrar con Google
            </button>
          </form>
        )}

        <p className="mt-4 text-center text-xs text-slate-500">
          Tu usuario es tu correo institucional @{ALLOWED_DOMAIN} (puedes escribir solo la parte antes de la @). La sesión dura 8 horas.
          Si no tienes contraseña, pídela al administrador.
        </p>
      </div>
    </main>
  );
}
