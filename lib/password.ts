/**
 * Contraseñas con scrypt (node:crypto, sin dependencias). Formato guardado:
 *   scrypt$N$r$p$<sal base64>$<hash base64>
 * Solo para el runtime de Node (no se importa desde el middleware).
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

const N = 16384;
const R = 8;
const P = 1;
const LARGO = 64;
export const MIN_LARGO_CONTRASENA = 8;

function scrypt(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => scryptCb(password, salt, keylen, opts, (e, k) => (e ? reject(e) : resolve(k))));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize("NFKC"), salt, LARGO, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, guardado: string | null | undefined): Promise<boolean> {
  if (!guardado) return false;
  const [alg, n, r, p, salt, hash] = guardado.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const esperado = Buffer.from(hash, "base64");
  const calculado = await scrypt(password.normalize("NFKC"), Buffer.from(salt, "base64"), esperado.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024,
  });
  return calculado.length === esperado.length && timingSafeEqual(calculado, esperado);
}

/** Hash ficticio para igualar el tiempo de respuesta cuando el usuario no existe. */
let ficticio: Promise<string> | null = null;
export function hashFicticio() {
  return (ficticio ??= hashPassword(randomBytes(16).toString("hex")));
}

/** Reglas mínimas de contraseña. Devuelve el motivo del rechazo o null. */
export function problemaContrasena(password: string): string | null {
  if (password.length < MIN_LARGO_CONTRASENA) return `La contraseña debe tener al menos ${MIN_LARGO_CONTRASENA} caracteres`;
  if (password.length > 200) return "La contraseña es demasiado larga";
  return null;
}

/** Contraseña temporal legible (sin caracteres confusos). */
export function contrasenaTemporal(largo = 12) {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const b = randomBytes(largo);
  return Array.from(b, (x) => abc[x % abc.length]).join("");
}
