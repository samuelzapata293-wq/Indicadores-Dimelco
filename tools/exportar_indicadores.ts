// Exporta a Excel los indicadores mensuales por equipo y por familia con el mismo motor de medidas de la
// web (validado contra Power BI): disponibilidad, meta, MTTR, MTBF, confiabilidad y probabilidad de falla.
//
// Uso:
//   bash tools/descargar_produccion.sh <carpeta_json>
//   npx vite-node tools/exportar_indicadores.ts -- <carpeta_json> <archivo.xlsx> [desde=2026-03] [hasta=2026-11] [horasDisp=24] [tConf=24]
//
// Criterios: DISP. GLOBAL = Mecánica, los 18 equipos del reporte (Resumen Disp.). Cada mes va del primer al
// último día; el mes de la última fecha de datos termina en esa fecha.
import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { convertirEquipo, convertirMeta, convertirParo, convertirResponsable, convertirTipoMantto } from "../src/datos/lectura";
import type { DatosModelo } from "../src/datos/tipos";
import { prepararModelo } from "../src/medidas/modelo";
import { EQUIPOS_RESUMEN, type Contexto, type HorasConf, type HorasDisp } from "../src/medidas/contexto";
import { resumenPorEquipo, resumenPorFamilia } from "../src/medidas/visuales";
import { calcularBase, parosDelContexto } from "../src/medidas/medidas";

const args = process.argv.slice(2).filter((a) => a !== "--");
const [carpeta, salida, desde = "2026-03", hasta = "2026-11", hDispTxt = "24", tConfTxt = "24"] = args;
if (!carpeta || !salida) {
  console.error("Uso: npx vite-node tools/exportar_indicadores.ts -- <carpeta_json> <archivo.xlsx> [desde] [hasta] [horasDisp] [tConf]");
  process.exit(1);
}
const hDisp = Number(hDispTxt) as HorasDisp;
const tConf = Number(tConfTxt) as HorasConf;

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
const modelo = prepararModelo(datos);
const ultimaFecha = modelo.maxFechaInicio;

// ---- meses ----
const NOMBRE_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
interface Mes { clave: string; etiqueta: string; ini: string; fin: string; parcial: boolean }
const dos = (n: number) => String(n).padStart(2, "0");
function meses(): Mes[] {
  const lista: Mes[] = [];
  let [a, m] = desde.split("-").map(Number);
  const [ah, mh] = hasta.split("-").map(Number);
  while (a < ah || (a === ah && m <= mh)) {
    const ini = `${a}-${dos(m)}-01`;
    const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
    let fin = `${a}-${dos(m)}-${dos(ultimo)}`;
    let parcial = false;
    if (ini > ultimaFecha) break;
    if (fin > ultimaFecha) { fin = ultimaFecha; parcial = true; }
    lista.push({ clave: `${a}-${dos(m)}`, etiqueta: `${NOMBRE_MES[m - 1]} ${a}${parcial ? ` (al ${fin.slice(8)}/${fin.slice(5, 7)})` : ""}`, ini, fin, parcial });
    m++; if (m > 12) { m = 1; a++; }
  }
  return lista;
}
const MESES = meses();
const ctxDe = (mes: Mes, equipos: readonly number[] = EQUIPOS_RESUMEN): Contexto => ({ ini: mes.ini, fin: mes.fin, equipos: [...equipos], disp: ["Mecánica"], hDisp, tConf });
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// ---- cálculo ----
interface Fila {
  mes: Mes; clave: string; nombre: string; sap?: number; familia: string;
  disp: number | null; meta: number | null; mttr: number | null; mtbf: number | null; conf: number; prob: number;
  fallas: number; hrsParo: number;
}
const filasEquipo: Fila[] = [];
const filasFamilia: Fila[] = [];
for (const mes of MESES) {
  const ctx = ctxDe(mes);
  for (const r of resumenPorEquipo(modelo, ctx)) {
    const c = ctxDe(mes, [r.id]);
    const b = calcularBase(parosDelContexto(modelo, c), c);
    filasEquipo.push({ mes, clave: String(r.id), nombre: r.descripcion, sap: r.id, familia: modelo.equipos.get(r.id)!.familia,
      disp: r.dispDin, meta: r.metaDisp, mttr: r.mttrH, mtbf: r.mtbfH, conf: r.confiabilidad, prob: r.probFalla, fallas: b.fallasNpi, hrsParo: b.paroGeneral / 60 });
  }
  for (const r of resumenPorFamilia(modelo, ctx)) {
    const c = ctxDe(mes, r.equipos);
    const b = calcularBase(parosDelContexto(modelo, c), c);
    filasFamilia.push({ mes, clave: r.familia, nombre: r.familia, familia: r.familia,
      disp: r.dispDin, meta: r.metaDisp, mttr: r.mttrH, mtbf: r.mtbfH, conf: r.confiabilidad, prob: r.probFalla, fallas: b.fallasNpi, hrsParo: b.paroGeneral / 60 });
  }
}

// ---- libro ----
const VERDE = "FF00493C", NARANJA = "FFF89221", CABECERA = "FF0B4A3C";
const FMT = { pct0: "0%", pct2: "0.00%", horas: "0.00", entero: "0" };
const libro = new ExcelJS.Workbook();
libro.creator = "Indicadores Dimelco";
libro.created = new Date();

function estiloCabecera(hoja: ExcelJS.Worksheet) {
  const fila = hoja.getRow(1);
  fila.font = { bold: true, color: { argb: "FFFFFFFF" } };
  fila.fill = { type: "pattern", pattern: "solid", fgColor: { argb: CABECERA } };
  fila.alignment = { vertical: "middle", wrapText: true };
  fila.height = 30;
  hoja.views = [{ state: "frozen", ySplit: 1, xSplit: 0 }];
}
function colorDisp(celda: ExcelJS.Cell, disp: number | null, meta: number | null) {
  if (disp === null || meta === null) return;
  celda.font = { bold: true, color: { argb: meta <= disp ? VERDE : NARANJA } };
}

function hojaLarga(nombre: string, filas: Fila[], porEquipo: boolean) {
  const h = libro.addWorksheet(nombre);
  const cols: Partial<ExcelJS.Column>[] = [
    { header: "Mes", key: "mes", width: 16 },
    { header: "Desde", key: "desde", width: 11 },
    { header: "Hasta", key: "hasta", width: 11 },
    ...(porEquipo ? [{ header: "SAP", key: "sap", width: 9 }, { header: "Equipo", key: "nombre", width: 46 }] : []),
    { header: "Familia", key: "familia", width: 28 },
    { header: "Disponibilidad %", key: "disp", width: 14, style: { numFmt: FMT.pct0 } },
    { header: "Meta %", key: "meta", width: 9, style: { numFmt: FMT.pct0 } },
    { header: "Cumple meta", key: "cumple", width: 11 },
    { header: "MTTR (h)", key: "mttr", width: 10, style: { numFmt: FMT.horas } },
    { header: "MTBF (h)", key: "mtbf", width: 10, style: { numFmt: FMT.horas } },
    { header: `Confiabilidad ${tConf} h %`, key: "conf", width: 14, style: { numFmt: FMT.pct2 } },
    { header: "Prob. de falla %", key: "prob", width: 13, style: { numFmt: FMT.pct2 } },
    { header: "Fallas NPI", key: "fallas", width: 10, style: { numFmt: FMT.entero } },
    { header: "Horas de paro", key: "hrs", width: 12, style: { numFmt: FMT.horas } },
  ];
  h.columns = cols;
  for (const f of filas) {
    const fila = h.addRow({
      mes: f.mes.etiqueta, desde: dmy(f.mes.ini), hasta: dmy(f.mes.fin), sap: f.sap, nombre: f.nombre, familia: f.familia,
      disp: f.disp, meta: f.meta, cumple: f.disp === null || f.meta === null ? "" : f.meta <= f.disp ? "Sí" : "No",
      mttr: f.mttr, mtbf: f.mtbf, conf: f.conf, prob: f.prob, fallas: f.fallas, hrs: f.hrsParo,
    });
    colorDisp(fila.getCell("disp"), f.disp, f.meta);
  }
  estiloCabecera(h);
  h.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
}

function hojaMatriz(nombre: string, filas: Fila[], campo: "disp" | "mttr" | "mtbf" | "conf", porEquipo: boolean) {
  const h = libro.addWorksheet(nombre);
  const fmt = campo === "disp" ? FMT.pct0 : campo === "conf" ? FMT.pct2 : FMT.horas;
  h.columns = [
    ...(porEquipo ? [{ header: "SAP", key: "sap", width: 9 }] : []),
    { header: porEquipo ? "Equipo" : "Familia", key: "nombre", width: porEquipo ? 46 : 28 },
    ...MESES.map((m) => ({ header: m.etiqueta, key: m.clave, width: 14, style: { numFmt: fmt } })),
  ];
  const claves = [...new Set(filas.map((f) => f.clave))];
  for (const clave of claves) {
    const deClave = filas.filter((f) => f.clave === clave);
    const valores: Record<string, unknown> = { sap: deClave[0].sap, nombre: deClave[0].nombre };
    for (const f of deClave) valores[f.mes.clave] = f[campo];
    const fila = h.addRow(valores);
    if (campo === "disp") for (const f of deClave) colorDisp(fila.getCell(f.mes.clave), f.disp, f.meta);
  }
  estiloCabecera(h);
}

hojaLarga("Por equipo", filasEquipo, true);
hojaLarga("Por familia", filasFamilia, false);
for (const [campo, nom] of [["disp", "Disp"], ["mttr", "MTTR"], ["mtbf", "MTBF"], ["conf", "Conf"]] as const) hojaMatriz(`${nom} equipo`, filasEquipo, campo, true);
for (const [campo, nom] of [["disp", "Disp"], ["mttr", "MTTR"], ["mtbf", "MTBF"], ["conf", "Conf"]] as const) hojaMatriz(`${nom} familia`, filasFamilia, campo, false);

const notas = libro.addWorksheet("Notas");
notas.columns = [{ width: 30 }, { width: 110 }];
const lineas: [string, string][] = [
  ["Fuente", `Base de producción de la web, última carga id ${carga.id ?? "?"} (${String(carga.fecha_carga ?? "").slice(0, 10)}, archivo ${carga.archivo ?? "?"}). Último paro: ${dmy(ultimaFecha)}.`],
  ["Equipos", "Los 18 equipos de Resumen Disp.; familias: las 5 a las que pertenecen."],
  ["Meses", `${MESES[0]?.etiqueta} a ${MESES.at(-1)?.etiqueta}. Cada mes va del día 1 al último día; el último mes termina en la fecha del último paro cargado.`],
  ["Disponibilidad", `DISP. GLOBAL = Mecánica; ${hDisp} h programadas por día. Disp = máx(0, tiempo programado - paro general en la ventana) / tiempo programado (Disp Din % de Power BI). Excluye paros T-FES-NI.`],
  ["Meta", "Meta_Disp de la hoja METASMTTO, ponderada por días del mes dentro del período (por familia: promedio de las metas de sus equipos)."],
  ["MTTR", "Horas de paro NPI de T-MTO-ME y T-MTO-EL en la ventana / número de fallas NPI. Vacío si no hubo fallas."],
  ["MTBF", "(Tiempo programado - paro NPI) en horas / número de fallas NPI. Vacío si no hubo fallas."],
  ["Confiabilidad", `R = e^(-t/MTBF) con t = ${tConf} h; 100 % si no hubo fallas (MTBF vacío) y 0 % si MTBF = 0. Prob. de falla = 1 - R.`],
  ["Fallas NPI", "Paros NPI de T-MTO-ME y T-MTO-EL con fin posterior al inicio que tocan el período."],
  ["Horas de paro", "Paro general (todos los responsables menos T-FES-NI) recortado al período con el tope diario de horas programadas."],
  ["Colores", "Disponibilidad en verde si cumple la meta (meta <= disponibilidad) y en naranja si no, como en la web."],
  ["Cálculo", "Mismo motor de medidas de la web (src/medidas), validado contra los valores publicados en Power BI."],
];
for (const [a, b] of lineas) {
  const r = notas.addRow([a, b]);
  r.getCell(1).font = { bold: true };
  r.getCell(2).alignment = { wrapText: true, vertical: "top" };
}

await libro.xlsx.writeFile(salida);
console.log(`Escrito ${salida}: ${filasEquipo.length} filas por equipo, ${filasFamilia.length} por familia, meses ${MESES.map((m) => m.clave).join(", ")}`);
