import Link from "next/link";
import { signOut } from "@/auth";
import { requireUser } from "@/lib/session";

const ROL_LABEL = { tecnico: "Técnico", coordinacion: "Coordinación", rrhh: "Recursos Humanos", admin: "Administrador", lectura: "Lectura" } as const;

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const r = user.role;
  const links = [
    { href: "/ce", label: "Tablero de CE", show: true },
    { href: "/subir", label: "Subir archivo", show: ["tecnico", "coordinacion", "admin"].includes(r) },
    { href: "/vacantes", label: "Vacantes", show: ["coordinacion", "admin", "rrhh", "tecnico"].includes(r) },
    { href: "/admin/centros", label: "Catálogo de centros", show: ["admin", "coordinacion"].includes(r) },
    { href: "/admin/usuarios", label: "Usuarios", show: r === "admin" },
    { href: "/admin/reglas", label: "Reglas", show: ["admin", "coordinacion"].includes(r) },
  ].filter((l) => l.show);

  return (
    <div className="min-h-screen">
      <header className="border-b border-mined-700 bg-mined-900 text-white">
        <div className="mx-auto flex max-w-[1500px] items-center gap-6 px-4 py-2">
          <Link href="/ce" className="font-semibold">Horarios 2027</Link>
          <nav className="flex flex-1 flex-wrap gap-1 text-sm">
            {links.map((l) => (
              <Link key={l.href} href={l.href} className="rounded px-2 py-1 text-mined-100 hover:bg-mined-700 hover:text-white">{l.label}</Link>
            ))}
          </nav>
          <Link href="/cuenta" className="text-right text-xs leading-tight hover:underline" title="Mi cuenta · cambiar contraseña">
            <div className="font-medium">{user.nombreCorto ?? user.name}</div>
            <div className="text-mined-100">{ROL_LABEL[r]}</div>
          </Link>
          <form action={async () => { "use server"; await signOut({ redirectTo: "/login" }); }}>
            <button className="rounded border border-mined-500 px-2 py-1 text-xs hover:bg-mined-700">Salir</button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] p-4">{children}</main>
    </div>
  );
}
