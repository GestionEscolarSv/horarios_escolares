import JSZip from "jszip";
import type { Hoja } from "./tablas";

const esc = (v: unknown) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** UTF-8 con BOM, separador coma (abre bien en Excel). */
export function aCSV(h: Hoja, borrador: boolean) {
  const lineas = [h.columnas, ...h.filas].map((r) => r.map(esc).join(","));
  if (borrador) lineas.unshift("BORRADOR");
  return "﻿" + lineas.join("\r\n");
}

export async function aZip(hojas: Hoja[], borrador: boolean, base: string) {
  const zip = new JSZip();
  for (const h of hojas) zip.file(`${base}_${h.nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "")}.csv`, aCSV(h, borrador));
  return zip.generateAsync({ type: "nodebuffer" });
}
