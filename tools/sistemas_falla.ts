// Clasifica cada falla en un sistema del equipo a partir de la descripción del paro. El Libro Maestro no trae
// columna de sistema: la Codificación es el modo de falla (FUGA, FRACTURA...), así que el sistema se deduce
// con palabras clave. Las reglas se revisan en orden y gana la primera que aparece en la descripción.
//
// El resultado incluye la palabra clave que decidió, para revisarla en la pestaña "Detalle fallas" del Excel.

export interface Clasificacion {
  sistema: string;
  regla: string;
}

/** Mayúsculas, sin tildes, con espacios simples y "Nº"/"N°" iguales. */
export function normalizarDescripcion(texto: string): string {
  return ` ${texto}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9/#]+/g, " ")
    .replace(/\s+/g, " ")
    .concat(" ");
}

// Cada patrón es un texto que se busca en la descripción normalizada (rodeada de espacios). Incluye las grafías
// que aparecen en los avisos (CHANK, GRIPERS, JOSTING, PONTESIOMETRO...).
const REGLAS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["Mantenimiento general", [" MANTENIMIENTO", " REPARACIONES VARIAS", " CORRECTIVO NO PROGRAMADO", " EXTENCION DE ORAS", " EXTENSION DE HORAS"]],
  ["Cabina y A/C", [
    " AIRE ACONDICIONADO", " A/C", " AC ", " CABINA", " ASIENTO", " PUERTA", " VIDRIO", " PARABRISA", " AIRE EN MAL ESTADO",
  ]],
  ["Llantas", [" LLANTA", " NEUMATIC", " RIN ", " RINES", " ESPARRAGO", " PINCHAD", " PONCHAD"]],
  ["Frenos", [" FRENO", " FRENAD", " FRENA ", " BALATA", " PASTILLA", " PARQUEO", " PARKING", " PARQUIN", " FRENANDO", " SE FRENA"]],
  ["Dirección", [" DIRECCION ", " DIRECCION DE", " DIRECCION EN", " CAJA DE DIRECCION", " ORBITROL", " VOLANTE"]],
  ["Transmisión", [
    " TRANSMI", " CONVERTIDOR", " DIFERENCIAL", " CARDAN", " CRUCETA", " CAJA DE CAMBIOS", " NO ENTRAN LOS CAMBIO",
    " NO ENTRA CAMBIO", " NO ENTRA EL CAMBIO", " NEUTRO", " MANDO FINAL", " CORONA", " PLANETARI", " EJE ", " TRACCION",
    " TRACCIONA", " NO CAMINA", " NO SE MUEVE", " TRASMI", " TRANSMISOIN", " MARCHA", " CAMBIOS DESACTIVADOS",
  ]],
  ["Perforación y empernado", [
    " PERFORA", " SHANK", " SHANG", " SHANCK", " CHANK", " CHANG ", " BROCA", " BARRA", " BARRENO", " VIGA", " BIGA",
    " DESLIZADERA", " SLAYBAR", " SLIDING", " MORDAZA", " MODAZA", " PERCUSION", " PERCUCION", " PERCUT", " MARTILLO", " ROTACION",
    " NO ROTA", " UNIDAD DE GIRO", " CARRUSEL", " CARRUCEL", " HELICOIDAL", " SPLIT", " CEMENTO", " CARTUCHO", " RESINA", " MALLA",
    " CENTRALIZADOR", " DOWEL", " STINGER", " STINKER", " TELESCOPIC", " BRAZO", " BRASITO", " ZOOM", " FEED", " AVANCE",
    " NO AVANZA", " RETRACCION", " COPLE", " ADAPTADOR", " BOOM", " COLLAR", " EMPERNA", " BARRIDO", " PASE DE AGUA", " AGUA",
    " TERMINAL DE AGUA", " BOMBA DE AGUA", " FALTA DE AGUA", " PRESION DE AGUA", " MANGUERA DE AGUA", " CABEZAL", " CADENA",
    " ACUMULADOR", " GRIPER", " GRIPPER", " DADOS", " DADO ", " DAMPER", " HOLDER", " MESA", " MEZA", " SPROCKET", " HOUSE DRUM",
    " PARAMETROS", " CALIBRACION", " DESCALIBRA", " SINSEL", " CINCEL", " TRICOS",
  ]],
  ["Enfriamiento", [
    " RADIADOR", " ENFRIADOR", " SOBRECALENT", " RECALENT", " CALENTAMIENTO", " VENTILADOR", " TEMPERATURA", " REFRIGERANTE",
    " REFRIGARANTE", " TERMOSTATO", " ASPA", " INTERCAMBIADOR", " PANAL",
  ]],
  ["Aire comprimido", [" COMPRESOR", " AIRE COMPRIMIDO", " PRESION DE AIRE", " SECADOR"]],
  ["Lubricación", [" LUBRICACION", " LUBRICADOR", " ENGRASE", " ENGRASAD", " GRASA"]],
  ["Eléctrico", [
    " ELECTROVALVULA", " ELECTRIC", " ELETRIC", " CABLE", " ARRANQUE", " ENCENDIDO", " ALTERNADOR", " BATERIA", " SENSOR", " LUCES", " LUZ ", " FOCO",
    " LAMPARA", " POTENCIOMETRO", " PONTESIOMETRO", " HOROMETRO", " SWITCH", " SWITH", " SUICHE", " MUFA", " TABLERO",
    " JOYSTICK", " JOSTICK", " JOSTING", " JOSTIN", " PANEL", " FUSIBLE", " BREAKER", " RELE", " RELAY", " SOLENOIDE", " BOBINA",
    " CONTACTOR", " ARNES", " ARNE ", " CONECTOR", " PLACA DE CONEXION", " MONITOR", " PANTALLA", " DISPLAY", " DISPLEY",
    " COMPUTADORA", " MODULO", " ECM", " CORTO CIRCUITO", " VOLTAJE", " BOCINA", " PITO", " ALARMA", " SIN ENERGIA", " ENCHUFE",
    " INTERRUPTOR", " BOTON", " PARO DE EMERGENCIA", " SENAL", " MASTER", " GABINETE", " TRANSFORMADOR", " ENROLLADOR",
  ]],
  ["Motor diésel", [
    " MOTOR", " INYECTOR", " INYECCION", " TURBO", " COMBUSTIBLE", " DIESEL", " ACELERA", " FILTRO DE AIRE", " CULATA",
    " CIGUENAL", " ESCAPE", " SILENCIADOR", " CATALIZADOR", " FAJA", " CORREA", " BANDA", " DESFORZAD", " DEFORZAD",
    " PIERDE FUERZA", " SE APAGA", " SE APAGO", " APAGA", " NO ENCIENDE", " NO ARRANCA", " HUMO", " PURIFICADOR",
    " REVOLUCION", " RPM", " GOBERNADOR", " COMPRESION",
  ]],
  ["Hidráulico", [
    " HIDRAULIC", " MANGUER", " MANAGUER", " TERMINAL", " CILINDRO", " BOMBA", " VALVULA", " FUGA", " PRESION", " PRECION",
    " LEVANTE", " LEVANTA", " VOLTEO", " VASCULACION", " BASCULACION", " ARTICULA", " PILOTO", " MANDO", " RACOR", " ACOPLE",
    " NEPLO", " NIPLE", " FITTING", " ORING", " O RING", " SELLO", " RETEN", " EMPAQUE", " FILTRO", " ACEITE", " GATA", " GATO",
    " ESTABILIZADOR", " DIAFRAGMA", " DISTRIBUIDOR",
  ]],
  ["Estructura y chasis", [
    " EOD", " EMPUJE DE CARGA", " LENGUETA", " BODEGA", " CUBETA", " BALDE", " CUCHARON", " CUCHILLA", " UNA ", " PIN ", " PINES",
    " PASADOR", " BOCIN", " BUJE", " PERNO", " TUERCA", " PLATINA", " SOLDADURA", " SOLDAR", " CHASIS", " BANCADA", " GUARDA",
    " ESTRUCTURA", " PLATAFORMA", " CANASTA", " ESCALERA", " PELDANO", " GRADA", " BARANDA", " PROTECTOR", " FISURA", " GRIETA",
    " BISAGRA", " TAPA", " TAPON", " LAMINA", " SOPORTE", " CONTRAPESO", " LABIO", " DIENTE", " CUNA", " RODAMIENTO", " CHUMACERA",
    " ESPEJO", " RETROVISOR", " DEFENSA", " BRAZO",
  ]],
];

// Un espacio al final del patrón exige fin de palabra; el espacio inicial exige inicio de palabra.
const patron = (p: string): string => normalizarDescripcion(p).trimEnd() + (p.endsWith(" ") ? " " : "");
const REGLAS_NORM = REGLAS.map(([s, ps]) => [s, ps.map(patron)] as const);

/** Las palabras de perforación (brazo, boom, viga...) solo aplican a jumbos, perforadoras, empernadores y desatadores. */
const SISTEMA_PERFORACION = "Perforación y empernado";
const FAMILIAS_SIN_PERFORACION = ["CARGADORAS BP", "CARGADORAS BP FLOTA 3.5"];

export const SISTEMAS: readonly string[] = [...REGLAS.map(([s]) => s), "Sin clasificar"];

export function sistemaDeFalla(descripcion: string, idResponsable: string, familia: string): Clasificacion {
  const t = normalizarDescripcion(descripcion);
  const sinPerforacion = FAMILIAS_SIN_PERFORACION.includes(familia.trim().toUpperCase());
  for (const [sistema, patrones] of REGLAS_NORM) {
    if (sistema === SISTEMA_PERFORACION && sinPerforacion) continue;
    for (const p of patrones) if (t.includes(p)) return { sistema, regla: p.trim() };
  }
  if (idResponsable === "T-MTO-EL") return { sistema: "Eléctrico", regla: "responsable T-MTO-EL" };
  return { sistema: "Sin clasificar", regla: "" };
}
