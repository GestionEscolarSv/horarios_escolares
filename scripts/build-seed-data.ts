/**
 * Convierte los archivos fuente en JSON de semillas:
 *   data/archivo_maestro.csv  → data/centros.json   (catálogo de escuelas)
 *   data/personal_cge.csv     → data/usuarios.json  (tabla de usuarios)
 * Uso: npm run seed:build
 */
import fs from "node:fs";
import path from "node:path";
import { parsePersonal, parseMaestro } from "../lib/import/catalogos";

const dir = path.join(__dirname, "..", "data");
const read = (f: string) => fs.readFileSync(path.join(dir, f), "utf8");

const listaUsuarios = parsePersonal(read("personal_cge.csv"));
const { centros, sinTecnico } = parseMaestro(read("archivo_maestro.csv"), listaUsuarios);

fs.writeFileSync(path.join(dir, "usuarios.json"), JSON.stringify(listaUsuarios, null, 2));
fs.writeFileSync(path.join(dir, "centros.json"), JSON.stringify(centros));

const porRol = listaUsuarios.reduce<Record<string, number>>((a, u) => ((a[u.role] = (a[u.role] ?? 0) + 1), a), {});
console.log(`usuarios: ${listaUsuarios.length}`, porRol, `activos: ${listaUsuarios.filter((u) => u.activo).length}`);
console.log(`centros: ${centros.length}, con técnico enlazado: ${centros.filter((c) => c.tecnicoEmail).length}`);
console.log(`nombres de TGE sin usuario:`, sinTecnico);
