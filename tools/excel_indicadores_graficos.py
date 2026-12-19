"""Arma el Excel de indicadores mensuales (disponibilidad 24 h y 18 h, meta, MTTR, MTBF, confiabilidad 24 h y 18 h) con
gráficos de líneas nativos.

Entrada: el JSON de tools/calcular_indicadores_json.ts.
Uso: python3 -I tools/excel_indicadores_graficos.py <indicadores.json> <salida.xlsx>

Pestañas:
- "Resumen mensual": tabla como Resumen Disp. de la web, con la columna Mes; cada equipo se repite por mes.
- "Resumen familias": lo mismo por familia.
- Una pestaña por familia: por equipo, una fila con 4 gráficos alineados (Disponibilidad 24 h y 18 h con la meta
  punteada, MTTR, MTBF y Confiabilidad 24 h y 18 h); los equipos uno debajo de otro y al final la fila de la familia. Los datos que usan los
  gráficos están a la derecha de la pestaña.
- "Notas": fuente, período, criterios y fórmulas.
"""
import json
import sys

from openpyxl import Workbook
from openpyxl.chart import LineChart, Reference
from openpyxl.chart.label import DataLabelList
from openpyxl.chart.text import RichText, Text
from openpyxl.chart.title import Title
from openpyxl.drawing.text import CharacterProperties, Paragraph, ParagraphProperties, RegularTextRun
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.pagebreak import Break

VERDE_CAB = "0B4A3C"
SEM_VERDE = "5FB370"
SEM_ROJO = "F0625A"
COLOR_DISP = "D9B300"
COLOR_META = "12239E"
COLOR_MTTR = "F89221"
COLOR_MTBF = "00493C"
COLOR_DISP18 = "00493C"
COLOR_CONF = "2E75B6"
COLOR_CONF18 = "C55A11"
FAMILIAS_ORDEN = ["TIRO LARGO", "PERFORACION MECANIZADA", "EQUIPOS DE SOSTENIMIENTO", "CARGADORAS BP FLOTA 3.5", "CARGADORAS BP"]

entrada, salida = sys.argv[1], sys.argv[2]
d = json.load(open(entrada, encoding="utf-8"))
meses = d["meses"]
etiqueta = {m["clave"]: m["etiqueta"] for m in meses}
# Texto del período para los títulos de los gráficos, p. ej. "Ene 2026 a Dic 2026 (al 10/12)".
periodo = f'{meses[0]["etiqueta"]} a {meses[-1]["etiqueta"]}'
orden_mes = {m["clave"]: i for i, m in enumerate(meses)}

cab_font = Font(bold=True, color="FFFFFF")
cab_fill = PatternFill("solid", fgColor=VERDE_CAB)
banda = PatternFill("solid", fgColor="F3F6F5")
linea_mes = Side(style="medium", color=VERDE_CAB)
fina = Side(style="thin", color="E3E3E3")


def cabecera(ws, titulos, anchos):
    ws.append(titulos)
    for i, (t, a) in enumerate(zip(titulos, anchos), start=1):
        c = ws.cell(row=1, column=i)
        c.font, c.fill = cab_font, cab_fill
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(i)].width = a
    ws.row_dimensions[1].height = 30
    ws.freeze_panes = "A2"


def semaforo(celda, disp, meta):
    if disp is None or meta is None:
        return
    celda.value = "●"
    celda.font = Font(color=SEM_VERDE if meta <= disp else SEM_ROJO, size=14)
    celda.alignment = Alignment(horizontal="center", vertical="center")


def tabla_resumen(ws, filas, por_equipo):
    if por_equipo:
        titulos = ["Mes", "EQUIPO", "DENOMINACION", "MTTR_Horas", "MTBF_Horas", "Meta_Disp", "", "Disponibilidad 24 h %",
                   "", "Disponibilidad 18 h %", "Confiabilidad 24 h %", "Confiabilidad 18 h %"]
        anchos = [20, 10, 46, 12, 12, 11, 4, 15, 4, 15, 15, 15]
    else:
        titulos = ["Mes", "Familia", "MTTR (Horas)", "MTBF (Horas)", "Meta_Disp", "", "Disponibilidad 24 h %",
                   "", "Disponibilidad 18 h %", "Confiabilidad 24 h %", "Confiabilidad 18 h %"]
        anchos = [20, 30, 13, 13, 11, 4, 15, 4, 15, 15, 15]
    cabecera(ws, titulos, anchos)
    mes_previo, par = None, False
    for f in filas:
        nuevo = f["mes"] != mes_previo
        if nuevo:
            par = not par
            mes_previo = f["mes"]
        base = [etiqueta[f["mes"]]] + ([f["sap"], f["descripcion"]] if por_equipo else [f["familia"]])
        ws.append(base + [f["mttr"], f["mtbf"], f["meta"], None, f["disp"], None, f["disp18"], f["conf"], f["conf18"]])
        r = ws.max_row
        n = len(base)
        ws.cell(r, n + 1).number_format = "0.00"
        ws.cell(r, n + 2).number_format = "0.00"
        ws.cell(r, n + 3).number_format = "0%"
        ws.cell(r, n + 5).number_format = "0%"
        ws.cell(r, n + 7).number_format = "0%"
        ws.cell(r, n + 8).number_format = "0%"
        ws.cell(r, n + 9).number_format = "0%"
        semaforo(ws.cell(r, n + 4), f["disp"], f["meta"])
        semaforo(ws.cell(r, n + 6), f["disp18"], f["meta"])
        for c in range(1, len(titulos) + 1):
            celda = ws.cell(r, c)
            if par:
                celda.fill = banda
            celda.border = Border(top=linea_mes if nuevo else fina, bottom=fina)
        ws.cell(r, 1).font = Font(bold=nuevo)
    ws.auto_filter.ref = f"A1:{get_column_letter(len(titulos))}{ws.max_row}"
    ws.print_title_rows = "1:1"
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0


def grafico(ws, titulo, cats, series, eje_pct, ancla, ancho=15.5, alto=7.2):
    ch = LineChart()
    # Título en 11 pt negrita (Excel usa 14 pt por defecto y los nombres largos pasan a dos líneas).
    ch.title = Title(tx=Text(rich=RichText(p=[Paragraph(pPr=ParagraphProperties(defRPr=CharacterProperties(sz=1100, b=True)),
                                                         r=[RegularTextRun(rPr=CharacterProperties(sz=1100, b=True), t=titulo)])])))
    # Título fuera del área de trazado (sin overlay, Excel lo encima sobre las líneas si falta).
    ch.title.overlay = False
    # Sin varyColors Excel trata una serie única como puntos de colores y pone un mes por entrada de leyenda.
    ch.varyColors = False
    ch.width, ch.height = ancho, alto
    if len(series) > 1:
        ch.legend.position = "b"
    else:
        ch.legend = None
    ch.x_axis.delete = False
    ch.y_axis.delete = False
    if eje_pct:
        ch.y_axis.scaling.min = 0
        ch.y_axis.scaling.max = 1
        ch.y_axis.majorUnit = 0.2
        ch.y_axis.number_format = "0%"
    else:
        ch.y_axis.number_format = "0"
    for ref, color, discontinua, etiquetas, fmt, *pos in series:
        ch.add_data(ref, titles_from_data=True)
        s = ch.series[-1]
        s.graphicalProperties.line.solidFill = color
        s.graphicalProperties.line.width = 22000
        s.smooth = False
        s.marker.symbol = "circle"
        s.marker.size = 5
        s.marker.graphicalProperties.solidFill = color
        s.marker.graphicalProperties.line.solidFill = color
        if discontinua:
            s.graphicalProperties.line.dashStyle = "dash"
            s.marker.symbol = "none"
        if etiquetas:
            s.dLbls = DataLabelList()
            s.dLbls.showVal = True
            s.dLbls.showSerName = s.dLbls.showCatName = s.dLbls.showLegendKey = False
            s.dLbls.position = pos[0] if pos else "t"
            s.dLbls.numFmt = fmt
    ch.set_categories(cats)
    ws.add_chart(ch, ancla)


# Columnas de datos de cada bloque (equipo o familia) que usan los gráficos: (campo, título, formato).
SERIES_DATOS = [("disp", "Disp. 24 h %", "0%"), ("meta", "Meta %", "0%"), ("disp18", "Disp. 18 h %", "0%"),
                ("mttr", "MTTR (h)", "0.00"), ("mtbf", "MTBF (h)", "0.00"), ("conf", "Confiabilidad 24 h %", "0%"),
                ("conf18", "Confiabilidad 18 h %", "0%")]


def hoja_familia(wb, familia, filas_eq, filas_fam):
    ws = wb.create_sheet(familia[:31])
    equipos = []
    for f in sorted(filas_eq, key=lambda x: x["descripcion"]):
        if f["sap"] not in [e["sap"] for e in equipos]:
            equipos.append(f)
    # Datos de los gráficos a la derecha (desde la columna AN): un bloque de columnas por equipo y uno por familia.
    col0 = 40
    ws.cell(1, col0, "Datos de los gráficos").font = Font(bold=True)
    ws.cell(2, col0, "Mes").font = Font(bold=True)
    # Eje x de los gráficos: solo el mes (Ene, Feb...) para que quepa en una línea; el año y el corte
    # del último mes van en la barra de título de cada bloque.
    for i, m in enumerate(meses):
        ws.cell(3 + i, col0, m["etiqueta"].split(" ")[0])
    ws.column_dimensions[get_column_letter(col0)].width = 20
    bloques = []
    lista = [(e["corto"], [f for f in filas_eq if f["sap"] == e["sap"]], e["descripcion"]) for e in equipos]
    lista.append((f"Familia {familia}", filas_fam, f"Familia {familia} ({len(equipos)} equipos)"))
    for b, (nombre, filas, largo) in enumerate(lista):
        c = col0 + 1 + b * len(SERIES_DATOS)
        ws.cell(1, c, nombre).font = Font(bold=True)
        for j, t in enumerate(t for _, t, _ in SERIES_DATOS):
            ws.cell(2, c + j, t).font = Font(bold=True)
            ws.column_dimensions[get_column_letter(c + j)].width = 13
        por_mes = {f["mes"]: f for f in filas}
        for i, m in enumerate(meses):
            f = por_mes.get(m["clave"], {})
            for j, (k, _, fmt) in enumerate(SERIES_DATOS):
                celda = ws.cell(3 + i, c + j, f.get(k))
                celda.number_format = fmt
        bloques.append((nombre, largo, c))

    cats = Reference(ws, min_col=col0, min_row=3, max_row=2 + len(meses))
    alto_bloque = 17  # filas por equipo: título + gráficos
    for b, (nombre, largo, c) in enumerate(bloques):
        fila = 1 + b * alto_bloque
        es_familia = b == len(bloques) - 1
        titulo = ws.cell(fila, 1, f"{largo}  ·  {periodo}")
        titulo.font = Font(bold=True, size=13, color="FFFFFF")
        relleno = PatternFill("solid", fgColor="00493C" if es_familia else VERDE_CAB)
        for k in range(1, 37):
            ws.cell(fila, k).fill = relleno
        ref = lambda j: Reference(ws, min_col=c + j, min_row=2, max_row=2 + len(meses))
        # Etiquetas de 24 h arriba del punto y de 18 h abajo, para que no se encimen.
        grafico(ws, f"{nombre} · Disp. 24 h y 18 h vs meta", cats,
                [(ref(0), COLOR_DISP, False, True, "0%", "t"), (ref(2), COLOR_DISP18, False, True, "0%", "b"),
                 (ref(1), COLOR_META, True, False, None)], True, f"A{fila + 1}")
        grafico(ws, f"{nombre} · MTTR (h)", cats, [(ref(3), COLOR_MTTR, False, True, "0.0")], False, f"J{fila + 1}")
        grafico(ws, f"{nombre} · MTBF (h)", cats, [(ref(4), COLOR_MTBF, False, True, "0.0")], False, f"S{fila + 1}")
        grafico(ws, f"{nombre} · Confiabilidad 24 h y 18 h", cats,
                [(ref(5), COLOR_CONF, False, True, "0%", "t"), (ref(6), COLOR_CONF18, False, True, "0%", "b")], True, f"AB{fila + 1}")
    ws.sheet_view.zoomScale = 85
    # Impresión: solo los gráficos (columnas A a AJ), horizontal y ajustado al ancho de una hoja.
    ws.print_area = f"A1:AJ{len(bloques) * alto_bloque}"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_LETTER
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    for b in range(1, len(bloques)):
        if b % 3 == 0:
            ws.row_breaks.append(Break(id=b * alto_bloque))


wb = Workbook()
eq_ordenados = sorted(d["equipos"], key=lambda f: (orden_mes[f["mes"]], f["descripcion"]))
tabla_resumen(wb.active, eq_ordenados, True)
wb.active.title = "Resumen mensual"
fam_ordenadas = sorted(d["familias"], key=lambda f: (orden_mes[f["mes"]], FAMILIAS_ORDEN.index(f["familia"]) if f["familia"] in FAMILIAS_ORDEN else 99))
tabla_resumen(wb.create_sheet("Resumen familias"), fam_ordenadas, False)

familias = [f for f in FAMILIAS_ORDEN if any(x["familia"] == f for x in d["familias"])]
familias += sorted({x["familia"] for x in d["familias"]} - set(familias))
for fam in familias:
    hoja_familia(wb, fam, [x for x in d["equipos"] if x["familia"] == fam], [x for x in d["familias"] if x["familia"] == fam])

notas = wb.create_sheet("Notas")
carga = d.get("carga") or {}
lineas = [
    ("Fuente", f"Base de producción de la web, carga id {carga.get('id', '?')} del {str(carga.get('fecha_carga', ''))[:10]}; último paro {d['ultimoParo']}."),
    ("Período", f"{meses[0]['ini']} a {meses[-1]['fin']}, por mes. {meses[-1]['etiqueta']} es parcial."),
    ("Equipos", "Los 18 equipos de Resumen Disp. y sus 5 familias."),
    ("Disponibilidad 24 h", f"Mecánica (DISP. GLOBAL = Mecánica), {d['hDisp']} h programadas por día. Disp = máx(0, tiempo programado - paro general en el período) / tiempo programado (Disp Din % de Power BI). Excluye paros T-FES-NI."),
    ("Disponibilidad 18 h", "Igual que la de 24 h con 18 h programadas por día: cada día de paro cuenta como máximo 18 h (Paro General 18h de Power BI). Se compara con la misma meta."),
    ("Confiabilidad 24 h", "exp(-24 / MTBF) con el MTBF de 24 h: probabilidad de operar 24 h sin falla. 100 % si no hubo fallas en el mes; 0 % si el MTBF es 0 (equipo detenido todo el mes)."),
    ("Confiabilidad 18 h", "exp(-18 / MTBF de 18 h), con el MTBF calculado sobre 18 h programadas por día: probabilidad de operar una jornada de 18 h sin falla. Mismos casos de 100 % y 0 %."),
    ("Meta", "Meta_Disp de la hoja METASMTTO del mes; por familia, promedio de las metas de sus equipos."),
    ("MTTR", "Horas de paro NPI de T-MTO-ME y T-MTO-EL en el período / número de fallas NPI. Vacío si no hubo fallas."),
    ("MTBF", "(Tiempo programado - paro NPI) en horas / número de fallas NPI. Vacío si no hubo fallas."),
    ("Semáforo", "Verde si la disponibilidad alcanza la meta (meta <= disponibilidad), rojo si no; uno para 24 h y otro para 18 h."),
    ("Gráficos", "En cada pestaña de familia: por equipo, un gráfico de disponibilidad con 24 h (amarillo), 18 h (verde) y la meta (azul punteada), MTTR, MTBF y un gráfico de confiabilidad con 24 h (azul) y 18 h (naranja); al final, los de la familia. Los datos de los gráficos están a la derecha de la pestaña (desde la columna AN)."),
    ("Cálculo", "Mismo motor de medidas de la web (src/medidas), validado contra los valores publicados en Power BI."),
]
notas.column_dimensions["A"].width = 18
notas.column_dimensions["B"].width = 120
for a, b in lineas:
    notas.append([a, b])
    notas.cell(notas.max_row, 1).font = Font(bold=True)
    notas.cell(notas.max_row, 2).alignment = Alignment(wrap_text=True, vertical="top")

wb.save(salida)
print(f"Escrito {salida}: pestañas {wb.sheetnames}")
