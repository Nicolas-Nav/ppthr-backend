#!/usr/bin/env bash
# Sube TODO a GCP de una: aplica los cambios de infra (Terraform) y despliega
# las imágenes reales (deploy.sh). Úsalo cada vez que cambies algo en
# ppthr-backend o ppthr-frontend y quieras que quede reflejado en producción.
#
# Uso:  cd ppthr-backend/infra && ./redeploy.sh
# Requiere: gcloud autenticado, Docker corriendo, y terraform.tfvars con los
# secretos reales (ver DEPLOY.md). No pide confirmación (-auto-approve): solo
# corre lo que ya está commiteado, no crea recursos destructivos por sí solo
# (agregar/cambiar sí, terraform avisa por consola si algo se destruiría).
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ 1/2 · Terraform apply (infra)"
(cd terraform && terraform apply -auto-approve)

echo ""
echo "▶ 2/2 · Build + push + deploy de las imágenes"
./deploy.sh

echo ""
echo "✔ Listo. URLs actuales:"
(cd terraform && terraform output)
