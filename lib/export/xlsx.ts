import ExcelJS from "exceljs";
import type { Hoja } from "./tablas";

export async function aExcel(hojas: Hoja[], borrador: boolean): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Generador de Horarios 2027";
  for (const h of hojas) {
    const ws = wb.addWorksheet(h.nombre);
    let fila = 1;
    if (borrador) {
      ws.getCell(1, 1).value = "BORRADOR — no es la versión final";
      ws.getCell(1, 1).font = { bold: true, color: { argb: "FFB91C1C" }, size: 14 };
      fila = 3;
    }
    ws.getRow(fila).values = h.columnas;
    ws.getRow(fila).font = { bold: true, color: { argb: "FFFFFFFF" } };
    ws.getRow(fila).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A4C8C" } };
    h.filas.forEach((r, i) => { ws.getRow(fila + 1 + i).values = r; });
    ws.columns.forEach((c, i) => {
      const max = Math.max(h.columnas[i]?.length ?? 8, ...h.filas.slice(0, 200).map((r) => String(r[i] ?? "").length));
      c.width = Math.min(Math.max(max + 2, 8), 60);
    });
    ws.views = [{ state: "frozen", ySplit: fila }];
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
