// Calcula con el motor de medidas de la web los indicadores mensuales (disponibilidad, meta, MTTR, MTBF) por
// equipo y por familia, y los escribe en JSON para tools/excel_indicadores_graficos.py, que arma el Excel
// con gráficos (exceljs no hace gráficos).
//
// Uso:
//   bash tools/descargar_produccion.sh <carpeta_json>
//   npx vite-node tools/calcular_indicadores_json.ts -- <carpeta_json> <salida.json> [desde=2026-01-01] [hasta=2026-12-10] [horasDisp=24]
//
// Criterios: DISP. GLOBAL = Mecánica, los 18 equipos de Resumen Disp. Cada mes va del día 1 al último día,
// recortado al rango desde/hasta y a la fecha del último paro cargado.
import { readFileSync, writeFileSync } from "node:fs";
import { convertirEquipo, convertirMeta, convertirParo, convertirResponsable, convertirTipoMantto } from "../src/datos/lectura";
import { prepararModelo } from "../src/medidas/modelo";
import { EQUIPOS_RESUMEN, type Contexto, type HorasDisp } from "../src/medidas/contexto";
import { resumenPorEquipo, resumenPorFamilia } from "../src/medidas/visuales";
import { nombreCorto } from "../src/pages/nombresCortos";

const args = process.argv.slice(2).filter((a) => a !== "--");
const [carpeta, salida, desde = "2026-01-01", hasta = "2026-12-10", hDispTxt = "24"] = args;
if (!carpeta || !salida) {
  console.error("Uso: npx vite-node tools/calcular_indicadores_json.ts -- <carpeta_json> <salida.json> [desde] [hasta] [horasDisp]");
  process.exit(1);
}
const hDisp = Number(hDispTxt) as HorasDisp;

type Crudo = Record<string, unknown>;
const leer = (t: string): Crudo[] => JSON.parse(readFileSync(`${carpeta}/${t}.json`, "utf8"));
const modelo = prepararModelo({
  equipos: leer("equipos").map(convertirEquipo),
  responsables: leer("responsables").map(convertirResponsable),
  tipos_mantto: leer("tipos_mantto").map(convertirTipoMantto),
  metas: leer("metas").map(convertirMeta),
  paros: leer("paros").map(convertirParo),
});
const carga = (JSON.parse(readFileSync(`${carpeta}/carga.json`, "utf8")) as Crudo[])[0] ?? {};
const tope = hasta < modelo.maxFechaInicio ? hasta : modelo.maxFechaInicio;

const NOMBRE_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const dos = (n: number) => String(n).padStart(2, "0");
interface Mes { clave: string; etiqueta: string; ini: string; fin: string }
const meses: Mes[] = [];
for (let [a, m] = desde.slice(0, 7).split("-").map(Number); ; ) {
  let ini = `${a}-${dos(m)}-01`;
  if (ini > tope) break;
  if (ini < desde) ini = desde;
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  let fin = `${a}-${dos(m)}-${dos(ultimo)}`;
  const parcial = fin > tope;
  if (parcial) fin = tope;
  meses.push({ clave: `${a}-${dos(m)}`, etiqueta: `${NOMBRE_MES[m - 1]} ${a}${parcial ? ` (al ${fin.slice(8)}/${fin.slice(5, 7)})` : ""}`, ini, fin });
  m++; if (m > 12) { m = 1; a++; }
}

const ctxDe = (mes: Mes, equipos: readonly number[] = EQUIPOS_RESUMEN): Contexto =>
  ({ ini: mes.ini, fin: mes.fin, equipos: [...equipos], disp: ["Mecánica"], hDisp, tConf: 24 });

const equipos: unknown[] = [];
const familias: unknown[] = [];
for (const mes of meses) {
  for (const r of resumenPorEquipo(modelo, ctxDe(mes))) {
    const e = modelo.equipos.get(r.id)!;
    equipos.push({ mes: mes.clave, sap: r.id, descripcion: r.descripcion, corto: nombreCorto(r.id, r.descripcion), familia: e.familia,
      disp: r.dispDin, meta: r.metaDisp, mttr: r.mttrH, mtbf: r.mtbfH });
  }
  for (const r of resumenPorFamilia(modelo, ctxDe(mes))) {
    familias.push({ mes: mes.clave, familia: r.familia, equipos: r.equipos, disp: r.dispDin, meta: r.metaDisp, mttr: r.mttrH, mtbf: r.mtbfH });
  }
}

writeFileSync(salida, JSON.stringify({
  generado: new Date().toISOString(), hDisp, carga, ultimoParo: modelo.maxFechaInicio, meses, equipos, familias,
}, null, 1));
console.log(`Escrito ${salida}: ${meses.length} meses (${meses[0]?.ini} a ${meses.at(-1)?.fin}), ${equipos.length} filas por equipo, ${familias.length} por familia`);
