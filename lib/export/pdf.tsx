import React from "react";
import { Document, Page, Text, View, StyleSheet, renderToBuffer } from "@react-pdf/renderer";
import type { DatosVersion, Indicadores, Jornada } from "@/lib/engine/types";
import type { RulesData } from "@/lib/rules/default";
import { nombreAsignatura } from "@/lib/rules/helpers";
import { COLORES, PENDIENTE_COLOR } from "@/lib/colors";

const st = StyleSheet.create({
  page: { padding: 24, fontSize: 8, fontFamily: "Helvetica" },
  h1: { fontSize: 16, fontFamily: "Helvetica-Bold", marginBottom: 4 },
  h2: { fontSize: 12, fontFamily: "Helvetica-Bold", marginBottom: 6 },
  muted: { color: "#64748b" },
  row: { flexDirection: "row" },
  cell: { flex: 1, borderWidth: 0.5, borderColor: "#cbd5e1", padding: 3, minHeight: 50 },
  head: { flex: 1, borderWidth: 0.5, borderColor: "#cbd5e1", padding: 3, backgroundColor: "#1a4c8c", color: "white", fontFamily: "Helvetica-Bold" },
  hora: { width: 70, borderWidth: 0.5, borderColor: "#cbd5e1", padding: 3, backgroundColor: "#f1f5f9" },
  receso: { textAlign: "center", backgroundColor: "#f8fafc", color: "#94a3b8", padding: 1, fontSize: 6 },
  water: { position: "absolute", top: 230, left: 170, fontSize: 96, color: "#ef4444", opacity: 0.18, transform: "rotate(-25deg)" },
  kpi: { width: "23%", margin: "1%", padding: 8, borderWidth: 0.5, borderColor: "#cbd5e1", borderRadius: 4 },
  tag: { color: "#92400e", backgroundColor: "#fef3c7", padding: 2, fontSize: 7 },
});

type Props = { d: DatosVersion; ind: Indicadores; rd: RulesData; version: number; borrador: boolean };

function Marca({ borrador }: { borrador: boolean }) {
  return borrador ? <Text style={st.water} fixed>BORRADOR</Text> : null;
}

function Grilla({ celda, jornada, rd }: { celda: (dia: number, b: number) => { titulo: string; sub: string; bg: string; fg: string; rayado?: boolean; gris?: boolean } | null; jornada: Jornada; rd: RulesData }) {
  const J = rd.jornadas[jornada];
  return (
    <View>
      <View style={st.row}>
        <Text style={[st.hora, { fontFamily: "Helvetica-Bold" }]}>Hora</Text>
        {rd.dias.map((d) => <Text key={d} style={st.head}>{d}</Text>)}
      </View>
      {[1, 2, 3, 4, 5].map((b) => (
        <View key={b}>
          {(b === 2 || b === 4) && <Text style={st.receso}>Receso {J.recesos[b === 2 ? 0 : 1].join("–")}</Text>}
          <View style={st.row}>
            <Text style={st.hora}>{b}.ª{"\n"}{J.bloques[b - 1].inicio}–{J.bloques[b - 1].fin}</Text>
            {rd.dias.map((_, di) => {
              const c = celda(di, b);
              return (
                <View key={di} style={[st.cell, c ? { backgroundColor: c.gris ? "#e5e7eb" : c.bg, borderStyle: c.rayado ? "dashed" : "solid", borderWidth: c.rayado ? 1.2 : 0.5 } : {}]}>
                  {c && <Text style={{ color: c.fg, fontFamily: "Helvetica-Bold" }}>{c.titulo}</Text>}
                  {c && <Text style={{ color: c.fg }}>{c.sub}</Text>}
                </View>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

function Doc({ d, ind, rd, version, borrador }: Props) {
  const tar = new Map(d.tareas.map((t) => [t.id, t]));
  const sec = new Map(d.secciones.map((s) => [s.id, s]));
  const doc = new Map(d.docentes.map((x) => [x.id, x]));
  const N = (a: string) => nombreAsignatura(a as never, d.centro.fase, rd);
  const pie = `CE ${d.centro.codigo} · ${d.centro.nombre} · Horario 2027 v${version}${borrador ? " · BORRADOR" : ""}`;
  const kpis: [string, string | number][] = [
    ["Secciones", ind.secciones], ["Horas semanales", ind.horas], ["Cobertura", `${ind.cobertura} %`], ["Horas sin docente", ind.horasPendientes],
    ["Plazas (reorganizando)", ind.plazas], ["Plazas (sin reorganizar)", ind.plazasSinReorganizar], ["Choques", ind.choques], ["Obligaciones no cumplidas", ind.obligacionesIncumplidas],
  ];
  return (
    <Document title={`Horario 2027 ${d.centro.codigo}`}>
      <Page size="LETTER" orientation="landscape" style={st.page}>
        <Text style={st.muted}>Modernización Educativa · Coordinación de Gestión Escolar</Text>
        <Text style={st.h1}>Propuesta de horario 2027</Text>
        <Text style={{ fontSize: 13 }}>CE {d.centro.codigo} · {d.centro.nombre}</Text>
        <Text style={st.muted}>Grupo {d.centro.grupo ?? "—"} · Distrito {d.centro.distrito} · Fase {d.centro.fase} · {d.centro.tipo} · Versión {version}</Text>
        <View style={[st.row, { flexWrap: "wrap", marginTop: 16 }]}>
          {kpis.map(([k, v]) => <View key={k} style={st.kpi}><Text style={st.muted}>{k}</Text><Text style={{ fontSize: 16, fontFamily: "Helvetica-Bold" }}>{v}</Text></View>)}
        </View>
        {d.alertas.length > 0 && <View style={{ marginTop: 12 }}><Text style={st.h2}>Alertas</Text>{d.alertas.slice(0, 25).map((a, i) => <Text key={i}>• [{a.tipo}] {a.mensaje}</Text>)}</View>}
        <Marca borrador={borrador} />
          <Text style={[st.muted, { position: "absolute", bottom: 12, left: 24 }]} fixed>{pie}</Text>
      </Page>

      {d.secciones.map((s) => (
        <Page key={s.id} size="LETTER" orientation="landscape" style={st.page}>
          <Text style={st.h2}>{s.label} · {s.jornada === "M" ? "Mañana" : "Tarde"} · Tipología {s.tipologia}{s.titular ? (s.aula ? " · Multigrado" : " · Grado único") : ""}</Text>
          <Grilla jornada={s.jornada} rd={rd} celda={(di, b) => {
            const c = d.plan.find((x) => x.seccionId === s.id && x.dia === di && x.bloque === b);
            const t = c && tar.get(c.tareaId);
            if (!t) return null;
            const col = t.docenteId ? COLORES[t.asignatura] : { ...COLORES[t.asignatura], ...PENDIENTE_COLOR };
            return { titulo: N(t.asignatura), sub: t.docenteId ? doc.get(t.docenteId)?.nombre ?? "" : "Docente pendiente", bg: col.bg, fg: col.fg, rayado: COLORES[t.asignatura].rayado };
          }} />
          <Marca borrador={borrador} />
          <Text style={[st.muted, { position: "absolute", bottom: 12, left: 24 }]} fixed>{pie}</Text>
        </Page>
      ))}

      {d.docentes.filter((x) => d.tareas.some((t) => t.docenteId === x.id) || x.horasExternas.M + x.horasExternas.V > 0).flatMap((x) =>
        (["M", "V"] as Jornada[]).filter((j) => d.plan.some((c) => tar.get(c.tareaId)?.docenteId === x.id && sec.get(c.seccionId)?.jornada === j) || d.externos.some((e) => e.docenteId === x.id && e.jornada === j)).map((j) => (
          <Page key={`${x.id}${j}`} size="LETTER" orientation="landscape" style={st.page}>
            <Text style={st.h2}>{x.nombre} · {j === "M" ? "Mañana" : "Tarde"}</Text>
            <Text style={[st.muted, { marginBottom: 6 }]}>Áreas 2026: {x.areas.join(", ") || "—"}{x.nip ? ` · NIP ${x.nip}` : ""}</Text>
            <Grilla jornada={j} rd={rd} celda={(di, b) => {
              const c = d.plan.find((p) => p.dia === di && p.bloque === b && tar.get(p.tareaId)?.docenteId === x.id && sec.get(p.seccionId)?.jornada === j);
              if (c) { const t = tar.get(c.tareaId)!; const col = COLORES[t.asignatura]; return { titulo: N(t.asignatura), sub: sec.get(c.seccionId)!.label, bg: col.bg, fg: col.fg, rayado: col.rayado }; }
              const e = d.externos.find((z) => z.docenteId === x.id && z.jornada === j && z.dia === di && z.bloque === b);
              return e ? { titulo: `CE ${e.centro}`, sub: "Otro centro", bg: "#e5e7eb", fg: "#6b7280", gris: true } : null;
            }} />
            <Marca borrador={borrador} />
          <Text style={[st.muted, { position: "absolute", bottom: 12, left: 24 }]} fixed>{pie}</Text>
          </Page>
        )),
      )}

      {d.vacantes.map((v) => (
        <Page key={v.id} size="LETTER" orientation="landscape" style={st.page}>
          <Text style={st.tag}>Propuesta</Text>
          <Text style={st.h2}>Anexo · {v.nombre} · {v.jornada === "M" ? "Mañana" : "Tarde"} · {v.horas} h</Text>
          <Grilla jornada={v.jornada} rd={rd} celda={(di, b) => {
            const c = d.plan.find((p) => p.dia === di && p.bloque === b && v.tareaIds.includes(p.tareaId));
            if (!c) return null;
            const t = tar.get(c.tareaId)!; const col = COLORES[t.asignatura];
            return { titulo: N(t.asignatura), sub: sec.get(c.seccionId)!.label, bg: col.bg, fg: col.fg, rayado: col.rayado };
          }} />
          <Marca borrador={borrador} />
          <Text style={[st.muted, { position: "absolute", bottom: 12, left: 24 }]} fixed>{pie}</Text>
        </Page>
      ))}
    </Document>
  );
}

export async function aPDF(p: Props): Promise<Buffer> {
  return renderToBuffer(<Doc {...p} />);
}
