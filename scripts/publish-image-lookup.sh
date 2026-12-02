#!/usr/bin/env bash
# Consulta en el registro cada referencia que publicaría .github/workflows/publish-image.yml y la
# clasifica (openspec ci-publish-ghcr-image, design D5). Falla cerrado: solo "no encontrado" cuenta
# como ausente; cualquier otra respuesta aborta sin publicar. No escribe en el registro.
#
# Uso:     publish-image-lookup.sh <commit> <referencia>...
# Entorno: GH_TOKEN, PACKAGE_OWNER (organización), PACKAGE_NAME
# Salida:  state=absent|partial|published, digest=sha256:... y missing=<referencias> (formato
#          GITHUB_OUTPUT, por stdout). Los mensajes van por stderr.
set -euo pipefail

fail() {
  echo "::error::$*" >&2
  exit 1
}

[ "$#" -ge 2 ] || fail "uso: publish-image-lookup.sh <commit> <referencia>..."
commit=$1
shift

errors=$(mktemp)
trap 'rm -f "$errors"' EXIT

# Solo se consulta ante un "denied": un listado que no responde 200 nunca vale como "no existe".
package_is_listed() {
  local names
  names=$(gh api --paginate "orgs/${PACKAGE_OWNER}/packages?package_type=container&per_page=100" --jq '.[].name') ||
    fail "No se pudo listar los paquetes de contenedor de ${PACKAGE_OWNER}; no se publica nada."
  grep -qxF "$PACKAGE_NAME" <<<"$names"
}

digest=''
missing=()
found=0

for ref in "$@"; do
  if json=$(docker buildx imagetools inspect "$ref" --format '{{json .}}' 2>"$errors"); then
    parsed=$(node -e '
      const data = JSON.parse(require("fs").readFileSync(0, "utf8"));
      const digest = data.manifest?.digest ?? "";
      if (!/^sha256:[0-9a-f]{64}$/.test(digest)) process.exit(1);
      const revision = data.image?.config?.Labels?.["org.opencontainers.image.revision"];
      console.log(digest + " " + (revision || "-"));
    ' <<<"$json") || fail "Respuesta ilegible del registro para ${ref}."
    read -r ref_digest ref_revision <<<"$parsed"
    [ "$ref_revision" = "$commit" ] ||
      fail "${ref} ya existe con revision '${ref_revision}', distinta del commit ${commit}. No se sobrescribe."
    [ -z "$digest" ] || [ "$digest" = "$ref_digest" ] ||
      fail "Las etiquetas existentes apuntan a digests distintos (${digest} y ${ref_digest})."
    digest=$ref_digest
    found=$((found + 1))
    echo "${ref}: publicada (${ref_digest})" >&2
    continue
  fi

  cat "$errors" >&2
  # El registro responde 404 MANIFEST_UNKNOWN / NAME_UNKNOWN; buildx lo imprime como la línea exacta
  # "ERROR: <referencia>: not found".
  if tr -d '\r' <"$errors" | grep -qxF "ERROR: ${ref}: not found" ||
    grep -qiE 'manifest unknown|name unknown' "$errors"; then
    echo "${ref}: no encontrada" >&2
  elif grep -qiwE 'denied|unauthorized' "$errors"; then
    if package_is_listed; then
      fail "Acceso denegado a ${ref} aunque el paquete ${PACKAGE_NAME} existe."
    fi
    echo "${ref}: el paquete todavía no existe" >&2
  else
    fail "La consulta de ${ref} falló por un motivo distinto de 'no encontrado'; no se publica nada."
  fi
  missing+=("$ref")
done

if [ "$found" -eq 0 ]; then
  state=absent
elif [ "${#missing[@]}" -eq 0 ]; then
  state=published
else
  state=partial
fi

echo "state=${state}"
echo "digest=${digest}"
echo "missing=${missing[*]-}"
