"""Arma el Excel de pareto de fallas NPI mecánicas por sistema y por modo de falla, y el análisis de fallas recurrentes.

Entrada: el JSON de tools/calcular_fallas_json.ts (una fila por falla con sistema, modo de falla y horas).
Uso: python3 -I tools/excel_pareto_fallas.py <fallas.json> <salida.xlsx>

Pestañas:
- "Pareto general": los 18 equipos juntos. Cuatro paretos en una fila: horas y fallas por sistema, horas y fallas
  por modo de falla (Codificación). Debajo de cada gráfico, a la derecha, su tabla.
- Una pestaña por familia: un bloque por equipo con los mismos cuatro paretos y al final el bloque de la familia.
- "Fallas recurrentes": mismo equipo y sistema (y aparte mismo equipo y modo de falla) con 3 o más fallas en un mes.
- "Detalle fallas": cada falla con el sistema asignado y la palabra clave que lo decidió.
- "Notas": fuente, período, criterios.
"""
import json
import sys
from collections import Counter, defaultdict
from datetime import datetime

from openpyxl import Workbook
from openpyxl.chart import BarChart, LineChart, Reference
from openpyxl.chart.label import DataLabelList
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.pagebreak import Break

VERDE_CAB = "0B4A3C"
VERDE_FAM = "00493C"
COLOR_HORAS = "F89221"
COLOR_FALLAS = "D9B300"
COLOR_ACUM = "12239E"
COLOR_80 = "F0625A"
FAMILIAS_ORDEN = ["TIRO LARGO", "PERFORACION MECANIZADA", "EQUIPOS DE SOSTENIMIENTO", "CARGADORAS BP FLOTA 3.5", "CARGADORAS BP"]
MAX_MODOS = 10  # en el pareto por modo de falla, los 10 primeros y el resto en "Otros"
UMBRAL_RECURRENTE = 3
NOMBRE_MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]

entrada, salida = sys.argv[1], sys.argv[2]
d = json.load(open(entrada, encoding="utf-8"))
fallas = d["fallas"]
desde, hasta = d["desde"], d["hasta"]
fecha_txt = lambda iso: f"{iso[8:10]}/{iso[5:7]}/{iso[0:4]}"
periodo = f"{fecha_txt(desde)} al {fecha_txt(hasta)}"


def etiqueta_mes(clave):
    a, m = clave.split("-")
    txt = f"{NOMBRE_MES[int(m) - 1]} {a}"
    if clave == hasta[:7] and hasta[8:10] != "31":
        txt += f" (al {hasta[8:10]}/{hasta[5:7]})"
    return txt


cab_font = Font(bold=True, color="FFFFFF")
cab_fill = PatternFill("solid", fgColor=VERDE_CAB)
fina = Side(style="thin", color="E3E3E3")
marca80 = PatternFill("solid", fgColor="FCE9D6")


def cabecera(ws, fila, col, titulos):
    for i, t in enumerate(titulos):
        c = ws.cell(fila, col + i, t)
        c.font, c.fill = cab_font, cab_fill
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)


# ---------------------------------------------------------------------------------------------
# Pareto: datos y gráfico
# ---------------------------------------------------------------------------------------------

def datos_pareto(filas, campo, medida, limite=None):
    """Lista [(categoría, valor)] de mayor a menor; con límite, el resto se junta en "Otros" al final."""
    acum = defaultdict(float)
    for f in filas:
        acum[f[campo]] += f["horas"] if medida == "horas" else 1
    orden = sorted(acum.items(), key=lambda kv: (-kv[1], kv[0]))
    if limite and len(orden) > limite:
        resto = sum(v for _, v in orden[limite:])
        orden = orden[:limite] + [("Otros", resto)]
    return orden


def tabla_pareto(ws, fila, col, titulo_valor, datos, fmt):
    """Escribe Categoría, valor, %, % acumulado y 80 % desde (fila, col). Devuelve la última fila."""
    cabecera(ws, fila, col, ["Categoría", titulo_valor, "%", "% acumulado", "80 %"])
    total = sum(v for _, v in datos) or 1
    acum = 0.0
    for i, (cat, v) in enumerate(datos, start=1):
        previo = acum
        acum += v
        r = fila + i
        valores = [cat, v, v / total, acum / total, 0.8]
        for j, (val, f) in enumerate(zip(valores, [None, fmt, "0%", "0%", "0%"])):
            c = ws.cell(r, col + j, val)
            if f:
                c.number_format = f
            c.border = Border(bottom=fina)
        # Categorías del 80 %: las que se necesitan para llegar al 80 % del total.
        if previo / total < 0.8:
            for j in range(5):
                ws.cell(r, col + j).fill = marca80
    return fila + len(datos)


def grafico_pareto(ws, titulo, fila_cab, col, n, color, fmt, ancla, ancho=15.5, alto=10.5):
    cats = Reference(ws, min_col=col, min_row=fila_cab + 1, max_row=fila_cab + n)
    barras = BarChart()
    barras.type = "col"
    barras.title = titulo
    barras.title.overlay = False
    barras.varyColors = False
    barras.gapWidth = 40
    barras.width, barras.height = ancho, alto
    barras.add_data(Reference(ws, min_col=col + 1, min_row=fila_cab, max_row=fila_cab + n), titles_from_data=True)
    barras.set_categories(cats)
    s = barras.series[0]
    s.graphicalProperties.solidFill = color
    s.graphicalProperties.line.solidFill = color
    s.dLbls = DataLabelList()
    s.dLbls.showVal = True
    s.dLbls.showSerName = s.dLbls.showCatName = s.dLbls.showLegendKey = False
    s.dLbls.position = "outEnd"
    s.dLbls.numFmt = fmt
    barras.x_axis.delete = False
    barras.y_axis.delete = False
    barras.y_axis.number_format = "0"
    barras.y_axis.scaling.min = 0

    linea = LineChart()
    linea.varyColors = False
    linea.add_data(Reference(ws, min_col=col + 3, min_row=fila_cab, max_row=fila_cab + n), titles_from_data=True)
    linea.add_data(Reference(ws, min_col=col + 4, min_row=fila_cab, max_row=fila_cab + n), titles_from_data=True)
    acum, ochenta = linea.series
    acum.graphicalProperties.line.solidFill = COLOR_ACUM
    acum.graphicalProperties.line.width = 22000
    acum.marker.symbol = "circle"
    acum.marker.size = 5
    acum.marker.graphicalProperties.solidFill = COLOR_ACUM
    acum.marker.graphicalProperties.line.solidFill = COLOR_ACUM
    acum.smooth = False
    ochenta.graphicalProperties.line.solidFill = COLOR_80
    ochenta.graphicalProperties.line.dashStyle = "dash"
    ochenta.graphicalProperties.line.width = 15000
    ochenta.marker.symbol = "none"
    ochenta.smooth = False
    linea.y_axis.axId = 200
    linea.y_axis.scaling.min = 0
    linea.y_axis.scaling.max = 1
    linea.y_axis.majorUnit = 0.2
    linea.y_axis.number_format = "0%"
    linea.y_axis.crosses = "max"
    linea.y_axis.majorGridlines = None
    linea.y_axis.delete = False
    barras += linea
    barras.legend.position = "b"
    ws.add_chart(barras, ancla)


# ---------------------------------------------------------------------------------------------
# Bloque de 4 paretos (equipo, familia o general)
# ---------------------------------------------------------------------------------------------

ALTO_BLOQUE = 24          # filas por bloque: título + 23 (los gráficos ocupan unas 20 y las tablas hasta 17)
COL_GRAF = ["A", "J", "S", "AB"]
COL_DATOS = 38            # columna AL: tablas de los gráficos
PARETOS = [  # (campo, medida, título, color, formato, límite)
    ("sistema", "horas", "Horas por sistema", COLOR_HORAS, "0.0", None),
    ("sistema", "fallas", "Fallas por sistema", COLOR_FALLAS, "0", None),
    ("modo", "horas", "Horas por modo de falla", COLOR_HORAS, "0.0", MAX_MODOS),
    ("modo", "fallas", "Fallas por modo de falla", COLOR_FALLAS, "0", MAX_MODOS),
]


def bloque(ws, fila, titulo_barra, nombre_graf, filas, es_resumen):
    relleno = PatternFill("solid", fgColor=VERDE_FAM if es_resumen else VERDE_CAB)
    horas = sum(f["horas"] for f in filas)
    c = ws.cell(fila, 1, f"{titulo_barra}  ·  {periodo}  ·  {len(filas)} fallas  ·  {horas:,.1f} h de paro")
    c.font = Font(bold=True, size=13, color="FFFFFF")
    for k in range(1, 37):
        ws.cell(fila, k).fill = relleno
    if not filas:
        ws.cell(fila + 1, 1, "Sin fallas NPI mecánicas en el período.")
        return
    for i, (campo, medida, titulo, color, fmt, limite) in enumerate(PARETOS):
        datos = datos_pareto(filas, campo, medida, limite)
        col = COL_DATOS + i * 6
        ws.cell(fila, col, f"{nombre_graf} · {titulo}").font = Font(bold=True)
        tabla_pareto(ws, fila + 1, col, "Horas" if medida == "horas" else "Fallas", datos, fmt)
        grafico_pareto(ws, f"{nombre_graf} · {titulo}", fila + 1, col, len(datos), color, fmt, f"{COL_GRAF[i]}{fila + 2}")


def preparar_hoja_bloques(ws, n_bloques):
    ws.sheet_view.zoomScale = 80
    for i in range(4):
        base = COL_DATOS + i * 6
        anchos = [24, 9, 7, 11, 7, 3]
        for j, a in enumerate(anchos):
            ws.column_dimensions[get_column_letter(base + j)].width = a
    ws.print_area = f"A1:AJ{n_bloques * ALTO_BLOQUE}"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_LETTER
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    for b in range(1, n_bloques):
        if b % 2 == 0:
            ws.row_breaks.append(Break(id=b * ALTO_BLOQUE))


wb = Workbook()

# Pareto general
ws = wb.active
ws.title = "Pareto general"
bloque(ws, 1, f"PARETO GENERAL NPI MECÁNICAS · {len({f['sap'] for f in fallas})} EQUIPOS", "General", fallas, True)
preparar_hoja_bloques(ws, 1)

# Una pestaña por familia
por_familia = defaultdict(list)
for f in fallas:
    por_familia[f["familia"]].append(f)
familias = [x for x in FAMILIAS_ORDEN if x in por_familia] + sorted(x for x in por_familia if x not in FAMILIAS_ORDEN)
for fam in familias:
    ws = wb.create_sheet(fam[:31])
    filas_fam = por_familia[fam]
    equipos = sorted({(f["equipo"], f["sap"], f["corto"]) for f in filas_fam})
    for b, (equipo, sap, corto) in enumerate(equipos):
        bloque(ws, 1 + b * ALTO_BLOQUE, f"{equipo} ({sap})", corto, [f for f in filas_fam if f["sap"] == sap], False)
    bloque(ws, 1 + len(equipos) * ALTO_BLOQUE, f"FAMILIA {fam} ({len(equipos)} equipos)", f"Familia {fam}", filas_fam, True)
    preparar_hoja_bloques(ws, len(equipos) + 1)

# ---------------------------------------------------------------------------------------------
# Fallas recurrentes
# ---------------------------------------------------------------------------------------------

def grupos_recurrentes(campo):
    g = defaultdict(list)
    for f in fallas:
        g[(f["mes"], f["sap"], f[campo])].append(f)
    return {k: sorted(v, key=lambda x: x["inicio"]) for k, v in g.items() if len(v) >= UMBRAL_RECURRENTE}


rec_sis = grupos_recurrentes("sistema")
rec_modo = grupos_recurrentes("modo")
info_eq = {f["sap"]: f for f in fallas}

ws = wb.create_sheet("Fallas recurrentes")
ws.sheet_view.zoomScale = 85
ws.cell(1, 1, f"Fallas recurrentes: mismo equipo con {UMBRAL_RECURRENTE} o más fallas NPI mecánicas del mismo sistema (o del mismo modo de falla) dentro de un mismo mes · {periodo}").font = Font(bold=True, size=13, color=VERDE_CAB)

# 1) Resumen por equipo y sistema
fila = 3
ws.cell(fila, 1, "1. Resumen por equipo y sistema (casos con 3 o más fallas en el mes)").font = Font(bold=True, size=12)
fila += 1
cols_res = ["Familia", "Equipo", "Sistema", "Meses con recurrencia", "Fallas en esos meses", "Horas de paro en esos meses", "Meses"]
cabecera(ws, fila, 1, cols_res)
resumen = defaultdict(list)
for (mes, sap, sis), v in rec_sis.items():
    resumen[(sap, sis)].append((mes, v))
filas_res = sorted(resumen.items(), key=lambda kv: (-len(kv[1]), -sum(len(v) for _, v in kv[1]), info_eq[kv[0][0]]["corto"]))
ini_res = fila
for (sap, sis), meses in filas_res:
    fila += 1
    meses = sorted(meses)
    vals = [info_eq[sap]["familia"], info_eq[sap]["corto"], sis, len(meses), sum(len(v) for _, v in meses),
            sum(f["horas"] for _, v in meses for f in v), ", ".join(etiqueta_mes(m).split(" ")[0] for m, _ in meses)]
    for j, val in enumerate(vals):
        c = ws.cell(fila, 1 + j, val)
        c.border = Border(bottom=fina)
    ws.cell(fila, 6).number_format = "0.0"
fin_res = fila

# Gráfico: casos recurrentes (equipo-mes) por sistema
casos_sis = Counter(sis for (_, _, sis) in rec_sis)
col_g = 10
ws.cell(ini_res, col_g, "Sistema").font = cab_font
ws.cell(ini_res, col_g).fill = cab_fill
ws.cell(ini_res, col_g + 1, "Casos").font = cab_font
ws.cell(ini_res, col_g + 1).fill = cab_fill
orden_casos = sorted(casos_sis.items(), key=lambda kv: (-kv[1], kv[0]))
for i, (sis, n) in enumerate(orden_casos, start=1):
    ws.cell(ini_res + i, col_g, sis)
    ws.cell(ini_res + i, col_g + 1, n)
if orden_casos:
    g = BarChart()
    g.type = "bar"
    g.title = "Casos recurrentes (equipo y mes) por sistema"
    g.title.overlay = False
    g.varyColors = False
    g.legend = None
    g.width, g.height = 16, 9
    g.add_data(Reference(ws, min_col=col_g + 1, min_row=ini_res, max_row=ini_res + len(orden_casos)), titles_from_data=True)
    g.set_categories(Reference(ws, min_col=col_g, min_row=ini_res + 1, max_row=ini_res + len(orden_casos)))
    g.x_axis.scaling.orientation = "maxMin"  # el mayor arriba
    g.x_axis.delete = False
    g.y_axis.delete = False
    s = g.series[0]
    s.graphicalProperties.solidFill = COLOR_HORAS
    s.graphicalProperties.line.solidFill = COLOR_HORAS
    s.dLbls = DataLabelList()
    s.dLbls.showVal = True
    s.dLbls.showSerName = s.dLbls.showCatName = s.dLbls.showLegendKey = False
    ws.add_chart(g, f"{get_column_letter(col_g + 3)}{ini_res}")


def tabla_detalle(fila, titulo, grupos, campo_grupo, nombre_grupo, campo_otro, nombre_otro):
    ws.cell(fila, 1, titulo).font = Font(bold=True, size=12)
    fila += 1
    cabecera(ws, fila, 1, ["Mes", "Familia", "Equipo", nombre_grupo, "N.° de fallas", "Horas de paro", nombre_otro, "Fechas de inicio", "Descripciones"])
    orden = sorted(grupos.items(), key=lambda kv: (kv[0][0], -len(kv[1]), info_eq[kv[0][1]]["corto"]))
    mes_previo = None
    for (mes, sap, cat), v in orden:
        fila += 1
        otros = Counter(f[campo_otro] for f in v)
        vals = [etiqueta_mes(mes), info_eq[sap]["familia"], info_eq[sap]["corto"], cat, len(v), sum(f["horas"] for f in v),
                ", ".join(f"{k} ×{n}" for k, n in otros.most_common()),
                ", ".join(f"{f['inicio'][8:10]}/{f['inicio'][5:7]}" for f in v),
                " | ".join(f["descripcion"] for f in v)]
        borde = Border(top=Side(style="medium", color=VERDE_CAB) if mes != mes_previo else fina, bottom=fina)
        for j, val in enumerate(vals):
            c = ws.cell(fila, 1 + j, val)
            c.border = borde
            c.alignment = Alignment(vertical="top", wrap_text=j >= 6)
        ws.cell(fila, 1).font = Font(bold=mes != mes_previo)
        ws.cell(fila, 6).number_format = "0.0"
        mes_previo = mes
    return fila


fila = max(fin_res, ini_res + 19) + 3
fila = tabla_detalle(fila, "2. Detalle por equipo, mes y sistema (3 o más fallas del mismo sistema en el mes)", rec_sis,
                     "sistema", "Sistema", "modo", "Modos de falla")
fila += 3
tabla_detalle(fila, "3. Detalle por equipo, mes y modo de falla (3 o más fallas con la misma Codificación en el mes)", rec_modo,
              "modo", "Modo de falla", "sistema", "Sistemas")
for col, a in zip("ABCDEFGHI", [20, 26, 22, 24, 11, 11, 34, 30, 90]):
    ws.column_dimensions[col].width = a
ws.page_setup.orientation = "landscape"
ws.page_setup.paperSize = ws.PAPERSIZE_LETTER
ws.sheet_properties.pageSetUpPr.fitToPage = True
ws.page_setup.fitToWidth = 1
ws.page_setup.fitToHeight = 0

# ---------------------------------------------------------------------------------------------
# Detalle de fallas
# ---------------------------------------------------------------------------------------------
ws = wb.create_sheet("Detalle fallas")
titulos = ["Mes", "Familia", "SAP", "Equipo", "Aviso", "Inicio", "Fin", "Horas de paro", "Descripción del paro", "Cód. falla",
           "Modo de falla", "Sistema asignado", "Palabra clave", "Responsable"]
cabecera(ws, 1, 1, titulos)
ws.row_dimensions[1].height = 30
for f in sorted(fallas, key=lambda x: (x["inicio"], x["equipo"])):
    ws.append([etiqueta_mes(f["mes"]), f["familia"], f["sap"], f["equipo"], f["aviso"],
               datetime.strptime(f["inicio"], "%Y-%m-%d %H:%M"), datetime.strptime(f["fin"], "%Y-%m-%d %H:%M"), f["horas"],
               f["descripcion"], f["cod_falla"], f["modo"], f["sistema"], f["regla"], f["responsable"]])
    r = ws.max_row
    ws.cell(r, 6).number_format = ws.cell(r, 7).number_format = "dd/mm/yyyy hh:mm"
    ws.cell(r, 8).number_format = "0.00"
for col, a in zip("ABCDEFGHIJKLMN", [20, 26, 9, 44, 12, 16, 16, 10, 46, 9, 26, 22, 20, 12]):
    ws.column_dimensions[col].width = a
ws.freeze_panes = "A2"
ws.auto_filter.ref = f"A1:N{ws.max_row}"

# ---------------------------------------------------------------------------------------------
# Notas
# ---------------------------------------------------------------------------------------------
ws = wb.create_sheet("Notas")
carga = d.get("carga", {})
notas = [
    ("Fuente", f"Datos de producción de la web Indicadores Dimelco, carga id {carga.get('id', '?')} del {str(carga.get('fecha_carga', ''))[:10]} (archivo {carga.get('archivo', '')}); último paro cargado {fecha_txt(hasta)}."),
    ("Período", f"{periodo}. Diciembre llega hasta el {hasta[8:10]}/{hasta[5:7]}."),
    ("Equipos", "Los 18 equipos de Resumen Disp. en 5 familias."),
    ("Falla", "Paro NPI (no programado) de mantenimiento: responsable T-MTO-ME o T-MTO-EL, con fin mayor que inicio y que toca el período. Son las mismas fallas que cuentan en MTTR y MTBF (_Cantidad Fallas NPI)."),
    ("Horas de paro", "Minutos de la falla dentro del período (Paro NPI Ventana, 24 h por día) / 60."),
    ("Mes de la falla", "Mes de inicio de la falla; si empezó antes del 01/01, cuenta en enero."),
    ("Modo de falla", "Texto de la Codificación del SAP (columna Codif-txt-cód- de Data Mes): FUGA, FRACTURA, DESGASTE..."),
    ("Sistema", "El Libro Maestro no tiene columna de sistema. Se asigna con palabras clave de la descripción del paro (tools/sistemas_falla.ts), en este orden: Mantenimiento general, Cabina y A/C, Llantas, Frenos, Dirección, Transmisión, Perforación y empernado (solo jumbos, perforadoras, empernadores y desatadores), Enfriamiento, Aire comprimido, Lubricación, Eléctrico, Motor diésel, Hidráulico, Estructura y chasis. Gana la primera regla que aparece; si ninguna aparece y el responsable es T-MTO-EL, Eléctrico; si no, Sin clasificar. La pestaña Detalle fallas muestra la palabra clave de cada falla."),
    ("Pareto", f"Barras de mayor a menor, línea de % acumulado (eje derecho) y línea del 80 %. Las filas sombreadas de cada tabla son las categorías que suman el 80 %. En modo de falla se muestran los {MAX_MODOS} primeros y el resto en Otros."),
    ("Falla recurrente", f"Mismo equipo con {UMBRAL_RECURRENTE} o más fallas del mismo sistema dentro de un mismo mes (tabla 2), o del mismo modo de falla (tabla 3). La tabla 1 resume por equipo y sistema en cuántos meses pasó."),
]
ws.column_dimensions["A"].width = 20
ws.column_dimensions["B"].width = 120
for i, (k, v) in enumerate(notas, start=1):
    ws.cell(i, 1, k).font = Font(bold=True)
    c = ws.cell(i, 2, v)
    c.alignment = Alignment(wrap_text=True, vertical="top")
    ws.cell(i, 1).alignment = Alignment(vertical="top")

wb.save(salida)
print(f"Escrito {salida}: {len(fallas)} fallas; pestañas {wb.sheetnames}; recurrentes {len(rec_sis)} por sistema y {len(rec_modo)} por modo")
