# ─────────────────────────────────────────────────────────────────────────────
# Backend NestJS (ppthr-backend) para Cloud Run.
# Multi-stage: se compila con las herramientas nativas (bcrypt) y el runtime
# queda liviano. Escucha en $PORT (Cloud Run inyecta 8080).
# ─────────────────────────────────────────────────────────────────────────────

# ── Stage 1: build ──
FROM node:20-slim AS build
WORKDIR /app

# openssl → Prisma; python3/make/g++ → compilar bcrypt (binding nativo).
RUN apt-get update && apt-get install -y --no-install-recommends \
    openssl python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

# Instala dependencias con la lockfile (reproducible).
COPY package*.json ./
RUN npm ci

# Genera el cliente Prisma (schema en src/prisma) y compila TS → dist.
COPY . .
RUN npx prisma generate
RUN npm run build

# Poda las devDependencies para el runtime (mantiene bcrypt y @prisma/client).
RUN npm prune --omit=dev

# ── Stage 2: runtime ──
FROM node:20-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Prisma necesita openssl en runtime.
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

# Copia solo lo necesario para ejecutar (dist incluye los assets de informes,
# copiados por nest-cli). node_modules ya viene con el cliente Prisma generado.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/src/prisma ./src/prisma

# Cloud Run inyecta PORT=8080; la app lo lee vía app.config.
EXPOSE 8080
CMD ["node", "dist/main"]
