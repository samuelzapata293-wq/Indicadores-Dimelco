// Exporta a Excel los indicadores mensuales por equipo y por familia con el mismo motor de medidas de la
// web (validado contra Power BI): disponibilidad, meta, MTTR, MTBF, confiabilidad y probabilidad de falla,
// en dos versiones lado a lado: 24 h programadas por día (confiabilidad con t = 24 h) y 18 h (t = 18 h).
//
// Uso:
//   bash tools/descargar_produccion.sh <carpeta_json>
//   npx vite-node tools/exportar_indicadores.ts -- <carpeta_json> <archivo.xlsx> [desde=2026-03] [hasta=2026-11]
//
// Criterios: DISP. GLOBAL = Mecánica, los 18 equipos del reporte (Resumen Disp.). Cada mes va del primer al
// último día; el mes de la última fecha de datos termina en esa fecha.
import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { convertirEquipo, convertirMeta, convertirParo, convertirResponsable, convertirTipoMantto } from "../src/datos/lectura";
import type { DatosModelo } from "../src/datos/tipos";
import { prepararModelo, type Modelo } from "../src/medidas/modelo";
import { EQUIPOS_RESUMEN, type Contexto, type HorasConf, type HorasDisp } from "../src/medidas/contexto";
import { resumenPorEquipo, resumenPorFamilia } from "../src/medidas/visuales";
import { calcularBase, parosDelContexto } from "../src/medidas/medidas";

const args = process.argv.slice(2).filter((a) => a !== "--");
const [carpeta, salida, desde = "2026-03", hasta = "2026-11"] = args;
if (!carpeta || !salida) {
  console.error("Uso: npx vite-node tools/exportar_indicadores.ts -- <carpeta_json> <archivo.xlsx> [desde] [hasta]");
  process.exit(1);
}

/** Las dos versiones que se exportan: horas programadas por día y horizonte de la confiabilidad. */
const VERSIONES = [
  { id: "24", hDisp: 24 as HorasDisp, tConf: 24 as HorasConf },
  { id: "18", hDisp: 18 as HorasDisp, tConf: 18 as HorasConf },
] as const;
type IdVersion = (typeof VERSIONES)[number]["id"];

type Crudo = Record<string, unknown>;
const leer = (t: string): Crudo[] => JSON.parse(readFileSync(`${carpeta}/${t}.json`, "utf8"));
const datos: DatosModelo = {
  equipos: leer("equipos").map(convertirEquipo),
  responsables: leer("responsables").map(convertirResponsable),
  tipos_mantto: leer("tipos_mantto").map(convertirTipoMantto),
  metas: leer("metas").map(convertirMeta),
  paros: leer("paros").map(convertirParo),
};
const carga = (JSON.parse(readFileSync(`${carpeta}/carga.json`, "utf8")) as Crudo[])[0] ?? {};
const modelo: Modelo = prepararModelo(datos);
const ultimaFecha = modelo.maxFechaInicio;

// ---- meses ----
const NOMBRE_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
interface Mes { clave: string; etiqueta: string; ini: string; fin: string }
const dos = (n: number) => String(n).padStart(2, "0");
function meses(): Mes[] {
  const lista: Mes[] = [];
  let [a, m] = desde.split("-").map(Number);
  const [ah, mh] = hasta.split("-").map(Number);
  while (a < ah || (a === ah && m <= mh)) {
    const ini = `${a}-${dos(m)}-01`;
    if (ini > ultimaFecha) break;
    const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
    let fin = `${a}-${dos(m)}-${dos(ultimo)}`;
    let parcial = false;
    if (fin > ultimaFecha) { fin = ultimaFecha; parcial = true; }
    lista.push({ clave: `${a}-${dos(m)}`, etiqueta: `${NOMBRE_MES[m - 1]} ${a}${parcial ? ` (al ${fin.slice(8)}/${fin.slice(5, 7)})` : ""}`, ini, fin });
    m++; if (m > 12) { m = 1; a++; }
  }
  return lista;
}
const MESES = meses();
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const ctxDe = (mes: Mes, v: (typeof VERSIONES)[number], equipos: readonly number[] = EQUIPOS_RESUMEN): Contexto =>
  ({ ini: mes.ini, fin: mes.fin, equipos: [...equipos], disp: ["Mecánica"], hDisp: v.hDisp, tConf: v.tConf });

// ---- cálculo ----
interface Valores { disp: number | null; mttr: number | null; mtbf: number | null; conf: number; prob: number; hrsParo: number }
interface Fila {
  mes: Mes; clave: string; nombre: string; sap?: number; familia: string;
  meta: number | null; fallas: number;
  v: Record<IdVersion, Valores>;
}
const filasEquipo = new Map<string, Fila>();
const filasFamilia = new Map<string, Fila>();
for (const mes of MESES) {
  for (const ver of VERSIONES) {
    const ctx = ctxDe(mes, ver);
    for (const r of resumenPorEquipo(modelo, ctx)) {
      const c = ctxDe(mes, ver, [r.id]);
      const b = calcularBase(parosDelContexto(modelo, c), c);
      const k = `${mes.clave}|${r.id}`;
      const f = filasEquipo.get(k) ?? { mes, clave: String(r.id), nombre: r.descripcion, sap: r.id, familia: modelo.equipos.get(r.id)!.familia,
        meta: r.metaDisp, fallas: b.fallasNpi, v: {} as Record<IdVersion, Valores> };
      f.v[ver.id] = { disp: r.dispDin, mttr: r.mttrH, mtbf: r.mtbfH, conf: r.confiabilidad, prob: r.probFalla, hrsParo: b.paroGeneral / 60 };
      filasEquipo.set(k, f);
    }
    for (const r of resumenPorFamilia(modelo, ctx)) {
      const c = ctxDe(mes, ver, r.equipos);
      const b = calcularBase(parosDelContexto(modelo, c), c);
      const k = `${mes.clave}|${r.familia}`;
      const f = filasFamilia.get(k) ?? { mes, clave: r.familia, nombre: r.familia, familia: r.familia,
        meta: r.metaDisp, fallas: b.fallasNpi, v: {} as Record<IdVersion, Valores> };
      f.v[ver.id] = { disp: r.dispDin, mttr: r.mttrH, mtbf: r.mtbfH, conf: r.confiabilidad, prob: r.probFalla, hrsParo: b.paroGeneral / 60 };
      filasFamilia.set(k, f);
    }
  }
}
const listaEquipo = [...filasEquipo.values()];
const listaFamilia = [...filasFamilia.values()];

// ---- libro ----
const VERDE = "FF00493C", NARANJA = "FFF89221", CABECERA = "FF0B4A3C", CABECERA_18 = "FF2E6B5E";
const FMT = { pct0: "0%", pct2: "0.00%", horas: "0.00", entero: "0" };
const libro = new ExcelJS.Workbook();
libro.creator = "Indicadores Dimelco";
libro.created = new Date();

function estiloCabecera(hoja: ExcelJS.Worksheet, columnas18: number[] = []) {
  const fila = hoja.getRow(1);
  fila.font = { bold: true, color: { argb: "FFFFFFFF" } };
  fila.fill = { type: "pattern", pattern: "solid", fgColor: { argb: CABECERA } };
  fila.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  fila.height = 32;
  // Las columnas de 18 h llevan un verde algo más claro para distinguirlas de las de 24 h.
  for (const c of columnas18) fila.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: CABECERA_18 } };
  hoja.views = [{ state: "frozen", ySplit: 1, xSplit: 0 }];
}
function colorDisp(celda: ExcelJS.Cell, disp: number | null, meta: number | null) {
  if (disp === null || meta === null) return;
  celda.font = { bold: true, color: { argb: meta <= disp ? VERDE : NARANJA } };
}
const cumple = (d: number | null, m: number | null) => (d === null || m === null ? "" : m <= d ? "Sí" : "No");

/** Pares de columnas 24 h / 18 h: [clave, título, ancho, formato, valor]. */
const PARES: [string, (h: string, t: string) => string, number, string | undefined, (f: Fila, id: IdVersion) => unknown][] = [
  ["disp", (h) => `Disp. ${h} h %`, 11, FMT.pct0, (f, id) => f.v[id].disp],
  ["cumple", (h) => `Cumple meta ${h} h`, 10, undefined, (f, id) => cumple(f.v[id].disp, f.meta)],
  ["mttr", (h) => `MTTR ${h} h (h)`, 11, FMT.horas, (f, id) => f.v[id].mttr],
  ["mtbf", (h) => `MTBF ${h} h (h)`, 11, FMT.horas, (f, id) => f.v[id].mtbf],
  ["conf", (h, t) => `Confiab. ${h} h (t=${t} h) %`, 13, FMT.pct2, (f, id) => f.v[id].conf],
  ["prob", (h) => `Prob. falla ${h} h %`, 12, FMT.pct2, (f, id) => f.v[id].prob],
  ["hrs", (h) => `Horas de paro ${h} h`, 12, FMT.horas, (f, id) => f.v[id].hrsParo],
];

function hojaLarga(nombre: string, filas: Fila[], porEquipo: boolean) {
  const h = libro.addWorksheet(nombre);
  const comunes: Partial<ExcelJS.Column>[] = [
    { header: "Mes", key: "mes", width: 16 },
    { header: "Desde", key: "desde", width: 11 },
    { header: "Hasta", key: "hasta", width: 11 },
    ...(porEquipo ? [{ header: "SAP", key: "sap", width: 9 }, { header: "Equipo", key: "nombre", width: 46 }] : []),
    { header: "Familia", key: "familia", width: 28 },
    { header: "Meta %", key: "meta", width: 9, style: { numFmt: FMT.pct0 } },
    { header: "Fallas NPI", key: "fallas", width: 9, style: { numFmt: FMT.entero } },
  ];
  const pares: Partial<ExcelJS.Column>[] = [];
  const columnas18: number[] = [];
  for (const [clave, titulo, ancho, fmt] of PARES) {
    for (const v of VERSIONES) {
      pares.push({ header: titulo(v.id, String(v.tConf)), key: `${clave}${v.id}`, width: ancho, style: fmt ? { numFmt: fmt } : {} });
      if (v.id === "18") columnas18.push(comunes.length + pares.length);
    }
  }
  h.columns = [...comunes, ...pares];
  for (const f of filas) {
    const valores: Record<string, unknown> = {
      mes: f.mes.etiqueta, desde: dmy(f.mes.ini), hasta: dmy(f.mes.fin), sap: f.sap, nombre: f.nombre, familia: f.familia, meta: f.meta, fallas: f.fallas,
    };
    for (const [clave, , , , valor] of PARES) for (const v of VERSIONES) valores[`${clave}${v.id}`] = valor(f, v.id);
    const fila = h.addRow(valores);
    for (const v of VERSIONES) colorDisp(fila.getCell(`disp${v.id}`), f.v[v.id].disp, f.meta);
  }
  estiloCabecera(h, columnas18);
  h.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: comunes.length + pares.length } };
}

function hojaMatriz(nombre: string, filas: Fila[], campo: "disp" | "mttr" | "mtbf" | "conf", id: IdVersion, porEquipo: boolean) {
  const h = libro.addWorksheet(nombre);
  const fmt = campo === "disp" ? FMT.pct0 : campo === "conf" ? FMT.pct2 : FMT.horas;
  h.columns = [
    ...(porEquipo ? [{ header: "SAP", key: "sap", width: 9 }] : []),
    { header: porEquipo ? "Equipo" : "Familia", key: "nombre", width: porEquipo ? 46 : 28 },
    ...MESES.map((m) => ({ header: m.etiqueta, key: m.clave, width: 14, style: { numFmt: fmt } })),
  ];
  for (const clave of [...new Set(filas.map((f) => f.clave))]) {
    const deClave = filas.filter((f) => f.clave === clave);
    const valores: Record<string, unknown> = { sap: deClave[0].sap, nombre: deClave[0].nombre };
    for (const f of deClave) valores[f.mes.clave] = f.v[id][campo];
    const fila = h.addRow(valores);
    if (campo === "disp") for (const f of deClave) colorDisp(fila.getCell(f.mes.clave), f.v[id].disp, f.meta);
  }
  estiloCabecera(h);
}

hojaLarga("Por equipo", listaEquipo, true);
hojaLarga("Por familia", listaFamilia, false);
const MATRICES = [["disp", "Disp"], ["mttr", "MTTR"], ["mtbf", "MTBF"], ["conf", "Conf"]] as const;
for (const v of VERSIONES) {
  for (const [campo, nom] of MATRICES) hojaMatriz(`${nom} equipo ${v.id}h`, listaEquipo, campo, v.id, true);
  for (const [campo, nom] of MATRICES) hojaMatriz(`${nom} familia ${v.id}h`, listaFamilia, campo, v.id, false);
}

const notas = libro.addWorksheet("Notas");
notas.columns = [{ width: 30 }, { width: 110 }];
const lineas: [string, string][] = [
  ["Fuente", `Base de producción de la web, última carga id ${carga.id ?? "?"} (${String(carga.fecha_carga ?? "").slice(0, 10)}, archivo ${carga.archivo ?? "?"}). Último paro: ${dmy(ultimaFecha)}.`],
  ["Equipos", "Los 18 equipos de Resumen Disp.; familias: las 5 a las que pertenecen."],
  ["Meses", `${MESES[0]?.etiqueta} a ${MESES.at(-1)?.etiqueta}. Cada mes va del día 1 al último día; el último mes termina en la fecha del último paro cargado.`],
  ["Versiones", "Cada medida va en dos columnas: 24 h programadas por día con confiabilidad a t = 24 h, y 18 h programadas por día con confiabilidad a t = 18 h (encabezado en verde más claro). La meta y las fallas NPI son las mismas en ambas."],
  ["Disponibilidad", "DISP. GLOBAL = Mecánica. Disp = máx(0, tiempo programado - paro general en la ventana) / tiempo programado (Disp Din % de Power BI). Tiempo programado = días × horas por día × 60. Excluye paros T-FES-NI. En la versión 18 h, cada paro cuenta como máximo 18 h por día (igual que Var t: Disp = 18 hrs en Power BI)."],
  ["Meta", "Meta_Disp de la hoja METASMTTO, ponderada por días del mes dentro del período (por familia: promedio de las metas de sus equipos)."],
  ["MTTR", "Horas de paro NPI de T-MTO-ME y T-MTO-EL en la ventana / número de fallas NPI. Vacío si no hubo fallas."],
  ["MTBF", "(Tiempo programado - paro NPI) en horas / número de fallas NPI. Vacío si no hubo fallas."],
  ["Confiabilidad", "R = e^(-t/MTBF); 100 % si no hubo fallas (MTBF vacío) y 0 % si MTBF = 0. Prob. de falla = 1 - R."],
  ["Fallas NPI", "Paros NPI de T-MTO-ME y T-MTO-EL con fin posterior al inicio que tocan el período."],
  ["Horas de paro", "Paro general (todos los responsables menos T-FES-NI) recortado al período con el tope diario de horas programadas de cada versión."],
  ["Colores", "Disponibilidad en verde si cumple la meta (meta <= disponibilidad) y en naranja si no, como en la web."],
  ["Cálculo", "Mismo motor de medidas de la web (src/medidas), validado contra los valores publicados en Power BI."],
];
for (const [a, b] of lineas) {
  const r = notas.addRow([a, b]);
  r.getCell(1).font = { bold: true };
  r.getCell(2).alignment = { wrapText: true, vertical: "top" };
}

await libro.xlsx.writeFile(salida);
console.log(`Escrito ${salida}: ${listaEquipo.length} filas por equipo, ${listaFamilia.length} por familia, meses ${MESES.map((m) => m.clave).join(", ")}`);
