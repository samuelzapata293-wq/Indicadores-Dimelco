// Lista las fallas NPI mecánicas (las mismas que cuentan en MTTR y MTBF) de los 18 equipos de Resumen Disp. con su
// sistema, modo de falla y horas de paro, y las escribe en JSON para tools/excel_pareto_fallas.py.
//
// Uso:
//   bash tools/descargar_produccion.sh <carpeta_json>
//   npx vite-node tools/calcular_fallas_json.ts -- <carpeta_json> <salida.json> [desde=2026-01-01] [hasta=2026-12-10]
//
// Criterios: falla = paro NPI de mantenimiento (T-MTO-ME o T-MTO-EL), fin > inicio, que toca el período (igual
// que `_Cantidad Fallas NPI`). Horas = minutos de `Paro NPI Ventana` de esa falla / 60 (recortados al período,
// 24 h por día). Mes = mes de inicio de la falla (el primer mes si empezó antes del período).
import { readFileSync, writeFileSync } from "node:fs";
import { convertirEquipo, convertirMeta, convertirParo, convertirResponsable, convertirTipoMantto } from "../src/datos/lectura";
import { fin as finDeParo, inicio as inicioDeParo, serialADate } from "../src/datos/derivados";
import { prepararModelo } from "../src/medidas/modelo";
import { EQUIPOS_RESUMEN, type Contexto } from "../src/medidas/contexto";
import { fallasNpi, paroNpiVentana, parosDelContexto } from "../src/medidas/medidas";
import { nombreCorto } from "../src/pages/nombresCortos";
import { sistemaDeFalla } from "./sistemas_falla";

const args = process.argv.slice(2).filter((a) => a !== "--");
const [carpeta, salida, desde = "2026-01-01", hasta = "2026-12-10"] = args;
if (!carpeta || !salida) {
  console.error("Uso: npx vite-node tools/calcular_fallas_json.ts -- <carpeta_json> <salida.json> [desde] [hasta]");
  process.exit(1);
}

type Crudo = Record<string, unknown>;
const leer = (t: string): Crudo[] => JSON.parse(readFileSync(`${carpeta}/${t}.json`, "utf8"));
const paros = leer("paros").map(convertirParo);
const modelo = prepararModelo({
  equipos: leer("equipos").map(convertirEquipo),
  responsables: leer("responsables").map(convertirResponsable),
  tipos_mantto: leer("tipos_mantto").map(convertirTipoMantto),
  metas: leer("metas").map(convertirMeta),
  paros,
});
const carga = (JSON.parse(readFileSync(`${carpeta}/carga.json`, "utf8")) as Crudo[])[0] ?? {};
const tope = hasta < modelo.maxFechaInicio ? hasta : modelo.maxFechaInicio;

// El modelo no guarda la Codificación: se recupera del paro original por equipo, aviso, inicio y fin.
const clave = (id: number, aviso: number, ini: number, fin: number) => `${id}|${aviso}|${ini}|${fin}`;
const codificacion = new Map<string, { cod: string; texto: string }>();
for (const p of paros) codificacion.set(clave(p.id_equipo, p.aviso, inicioDeParo(p), finDeParo(p)), { cod: p.cod_falla.trim(), texto: p.texto_falla.trim() });

const ctx: Contexto = { ini: desde, fin: tope, equipos: [...EQUIPOS_RESUMEN], disp: ["Mecánica"], hDisp: 24, tConf: 24 };
const fechaHora = (serial: number) => serialADate(serial).toISOString().slice(0, 16).replace("T", " ");

const fallas: unknown[] = [];
for (const p of parosDelContexto(modelo, ctx)) {
  if (!p.npiMtto || fallasNpi([p], ctx) === 0) continue;
  const e = modelo.equipos.get(p.idEquipo)!;
  const inicio = fechaHora(p.inicio);
  const mes = inicio.slice(0, 10) < desde ? desde.slice(0, 7) : inicio.slice(0, 7);
  const cod = codificacion.get(clave(p.idEquipo, p.aviso, p.inicio, p.fin)) ?? { cod: "", texto: "" };
  const { sistema, regla } = sistemaDeFalla(p.descParo, p.idResponsable, e.familia);
  fallas.push({
    aviso: p.aviso, sap: p.idEquipo, equipo: e.descripcion, corto: nombreCorto(p.idEquipo, e.descripcion), familia: e.familia,
    mes, inicio, fin: fechaHora(p.fin), horas: paroNpiVentana([p], ctx) / 60, descripcion: p.descParo,
    cod_falla: cod.cod, modo: cod.texto || cod.cod || "(sin codificación)", responsable: p.idResponsable, sistema, regla,
  });
}

writeFileSync(salida, JSON.stringify({ generado: new Date().toISOString(), carga, desde, hasta: tope, fallas }, null, 1));
console.log(`Escrito ${salida}: ${fallas.length} fallas (${desde} a ${tope})`);
