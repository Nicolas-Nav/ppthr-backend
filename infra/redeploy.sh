#!/usr/bin/env bash
# Sube TODO a GCP de una: infra (Terraform), migraciones de la base y las
# imágenes reales (deploy.sh). Úsalo cada vez que cambies algo en
# ppthr-backend o ppthr-frontend y quieras que quede reflejado en producción.
#
# Uso:  cd ppthr-backend/infra && ./redeploy.sh
# Requiere: gcloud autenticado, Docker corriendo, y terraform.tfvars con los
# secretos reales (ver DEPLOY.md).
#
# Las migraciones van ANTES de subir las imágenes a propósito: si el código
# nuevo llegara primero, se caería contra un schema viejo (una columna o un
# valor de enum que todavía no existe).
set -euo pipefail
cd "$(dirname "$0")"

TFVARS="terraform/terraform.tfvars"
PROXY="./.bin/cloud-sql-proxy.exe"
PROXY_VERSION="v2.24.1"
# 15432 y no 5432: en Windows el 5432 suele estar tomado o bloqueado.
PUERTO_PROXY="${PUERTO_PROXY:-15432}"

echo "▶ 1/3 · Terraform apply (infra)"
(cd terraform && terraform apply -auto-approve)

echo ""
echo "▶ 2/3 · Migraciones de la base (Cloud SQL, vía Auth Proxy)"

DB_ENGINE="$(cd terraform && terraform output -raw db_engine)"
if [ "$DB_ENGINE" != "cloudsql" ]; then
  echo "  db_engine = $DB_ENGINE (no es cloudsql): me salto las migraciones."
else
  [ -f "$TFVARS" ] || {
    echo "  ERROR: falta $TFVARS (tiene la clave de la BD). Ver DEPLOY.md." >&2
    exit 1
  }

  # El binario del proxy está gitignored: si no está, se baja solo.
  if [ ! -f "$PROXY" ]; then
    echo "  Descargando cloud-sql-proxy $PROXY_VERSION…"
    mkdir -p .bin
    curl -sL -o "$PROXY" \
      "https://storage.googleapis.com/cloud-sql-connectors/cloud-sql-proxy/${PROXY_VERSION}/cloud-sql-proxy.x64.exe"
    chmod +x "$PROXY"
  fi

  valor_tfvar() { # $1 = nombre de la variable, $2 = valor por defecto
    local v
    v="$(grep -E "^\s*$1\s*=" "$TFVARS" | head -1 | sed -E 's/[^=]*=\s*"?([^"]*)"?\s*$/\1/')"
    echo "${v:-$2}"
  }
  DB_PASS="$(valor_tfvar db_password '')"
  DB_USER="$(valor_tfvar db_user 'ppthr_app')"
  DB_NAME="$(valor_tfvar db_name 'ppthr')"
  [ -n "$DB_PASS" ] || { echo "  ERROR: no encontré db_password en $TFVARS." >&2; exit 1; }

  CONN="$(cd terraform && terraform output -raw sql_connection_name)"
  LOG_PROXY="$(mktemp)"
  # --private-ip es obligatorio desde que la instancia dejó de tener IP pública
  # (H-06, ipv4_enabled = false). Sin esto el proxy intenta la IP pública, no la
  # encuentra y las migraciones no llegan a correr.
  #
  # Requiere que la máquina que ejecuta este script alcance la VPC. Si no
  # (por ejemplo desde un portátil fuera de la red), las opciones son un túnel
  # IAP o reactivar la IP pública SOLO durante la ventana de migración.
  "$PROXY" "$CONN" --private-ip --port "$PUERTO_PROXY" > "$LOG_PROXY" 2>&1 &
  PROXY_PID=$!
  # Pase lo que pase (error o Ctrl+C), el proxy se cierra.
  trap 'kill "$PROXY_PID" 2>/dev/null || true; rm -f "$LOG_PROXY"' EXIT

  echo -n "  Esperando al proxy"
  for _ in $(seq 1 30); do
    grep -q "ready for new connections" "$LOG_PROXY" && break
    if ! kill -0 "$PROXY_PID" 2>/dev/null; then
      echo ""; echo "  ERROR: el proxy murió al arrancar:" >&2; cat "$LOG_PROXY" >&2; exit 1
    fi
    echo -n "."; sleep 1
  done
  echo " listo."

  export DATABASE_URL="postgresql://${DB_USER}:${DB_PASS}@localhost:${PUERTO_PROXY}/${DB_NAME}"
  (cd .. && npx prisma migrate deploy --schema=src/prisma/schema.prisma)

  kill "$PROXY_PID" 2>/dev/null || true
  trap - EXIT
  rm -f "$LOG_PROXY"
fi

echo ""
echo "▶ 3/3 · Build + push + deploy de las imágenes"
./deploy.sh

echo ""
echo "✔ Listo. URLs actuales:"
(cd terraform && terraform output)
