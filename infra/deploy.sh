#!/usr/bin/env bash
# Construye, publica y despliega ambas imágenes a Cloud Run.
# Uso:  ./deploy.sh
# Requiere: gcloud autenticado (gcloud auth login) y las rutas de los repos.
set -euo pipefail

# ── Config (ajusta) ─────────────────────────────────────────────────────────
PROJECT_ID="ppt-hr-mvp"
REGION="southamerica-west1"
REPO="ppthr"
BACKEND_DIR="$(cd "$(dirname "$0")/../.." && pwd)/ppthr-backend"
FRONTEND_DIR="$(cd "$(dirname "$0")/../.." && pwd)/ppthr-frontend"
# NEXT_PUBLIC_API_URL horneado en el frontend. Si no se define por fuera, se
# toma del output de Terraform (la URL *.run.app del backend), que es lo que
# sirve mientras no haya dominio propio. Con dominio: API_DOMAIN=https://api.ppthr.cl ./deploy.sh
API_DOMAIN="${API_DOMAIN:-$(terraform -chdir="$(dirname "$0")/terraform" output -raw backend_url)}"
# ─────────────────────────────────────────────────────────────────────────────

AR="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}"
TAG="$(date +%Y%m%d-%H%M%S)"

gcloud config set project "$PROJECT_ID"
gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet

echo "▶ Backend: build & push"
docker build -t "${AR}/backend:${TAG}" -t "${AR}/backend:latest" "$BACKEND_DIR"
docker push "${AR}/backend:${TAG}"
docker push "${AR}/backend:latest"

echo "▶ Frontend: build & push (NEXT_PUBLIC_API_URL=${API_DOMAIN})"
docker build \
  --build-arg "NEXT_PUBLIC_API_URL=${API_DOMAIN}" \
  -t "${AR}/frontend:${TAG}" -t "${AR}/frontend:latest" "$FRONTEND_DIR"
docker push "${AR}/frontend:${TAG}"
docker push "${AR}/frontend:latest"

echo "▶ Deploy a Cloud Run"
gcloud run deploy ppthr-backend  --region "$REGION" --image "${AR}/backend:${TAG}"
gcloud run deploy ppthr-frontend --region "$REGION" --image "${AR}/frontend:${TAG}"

echo "✔ Listo. Revisiones desplegadas con tag ${TAG}."
