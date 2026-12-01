#!/usr/bin/env bash
# Descarga las cinco tablas de la base de producción (solo lectura, con la llave anon pública que usa la
# web) a archivos JSON, para cálculos fuera del navegador como tools/exportar_indicadores.ts.
# Uso: bash tools/descargar_produccion.sh <carpeta_destino>
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${1:?Falta la carpeta de destino}"
mkdir -p "$DEST"
WF="$RAIZ/.github/workflows/web.yml"
U="$(grep -o 'VITE_SUPABASE_URL: [^ ]*' "$WF" | awk '{print $2}')/rest/v1"
K="$(grep -o 'VITE_SUPABASE_ANON_KEY: [^ ]*' "$WF" | awk '{print $2}')"

baja() {
  local tabla=$1 columnas=$2 orden=$3 i=0
  python3 -I - "$DEST/$tabla.json" <<'EOF' >/dev/null
import sys, json; json.dump([], open(sys.argv[1], "w"))
EOF
  while :; do
    curl -sf -H "apikey: $K" -H "Authorization: Bearer $K" \
      "$U/$tabla?select=$columnas&order=$orden&limit=1000&offset=$((i * 1000))" > "$DEST/.pagina.json"
    n=$(python3 -I - "$DEST/$tabla.json" "$DEST/.pagina.json" <<'EOF'
import sys, json
todo = json.load(open(sys.argv[1])); pagina = json.load(open(sys.argv[2]))
todo.extend(pagina); json.dump(todo, open(sys.argv[1], "w")); print(len(pagina))
EOF
)
    i=$((i + 1))
    [ "$n" -lt 1000 ] && break
  done
  rm -f "$DEST/.pagina.json"
  echo "$tabla: $(python3 -I -c "import json,sys;print(len(json.load(open(sys.argv[1]))))" "$DEST/$tabla.json") filas"
}

baja equipos "id_equipo,descripcion,familia" id_equipo
baja responsables "id_responsable,denominacion,responsable,disponibilidad" id_responsable
baja tipos_mantto "id_tipo_mantto,descripcion" id_tipo_mantto
baja metas "mes,equipo_descripcion,meta_disp,meta_mttr,meta_mtbf,meta_conf" id
baja paros "aviso,id_equipo,fecha_inicio,hora_inicio,fecha_fin,hora_fin,duracion_min,desc_paro,id_responsable,cod_falla,texto_falla,id_tipo_mantto,tipo_paro_pp_npi,resumen" id
curl -sf -H "apikey: $K" -H "Authorization: Bearer $K" \
  "$U/cargas?select=id,fecha_carga,archivo,fecha_max&order=id.desc&limit=1" > "$DEST/carga.json"
echo "última carga: $(cat "$DEST/carga.json")"
