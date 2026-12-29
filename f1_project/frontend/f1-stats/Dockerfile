# syntax=docker/dockerfile:1
# Vite + React build served by nginx. Build context: f1_project/frontend/f1-stats
# VITE_* values are baked into the bundle at build time (public values only;
# never pass the Supabase service-role key here).
FROM node:22-alpine AS build

WORKDIR /app

# .npmrc enables legacy-peer-deps for the three.js / fiber alpha peer ranges.
COPY package.json package-lock.json .npmrc ./
# Workaround for npm's optional-deps bug (rollup/swc platform binaries): a clean
# install after removing the copied tree guarantees the linux binaries exist.
RUN npm ci && rm -rf node_modules && npm install --no-audit --no-fund --prefer-offline

COPY index.html vite.config.js jsconfig.json components.json ./
COPY public ./public
COPY src ./src

ARG VITE_API_URL=http://localhost:8000
ARG VITE_IMAGE_UPLOAD_API_URL=http://localhost:8081
ARG VITE_SUPABASE_URL=
ARG VITE_SUPABASE_ANON_KEY=
ENV VITE_API_URL=$VITE_API_URL \
    VITE_IMAGE_UPLOAD_API_URL=$VITE_IMAGE_UPLOAD_API_URL \
    VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY
RUN npm run build

FROM nginx:1.27-alpine AS runtime

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
