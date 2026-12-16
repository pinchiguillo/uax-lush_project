# Imágenes de la app Vite. Las dependencias se instalan una vez en `deps`; las
# etapas `test` y `build` salen de ahí, así que el host no necesita Node.
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Lint, build y tests, todo dentro del contenedor.
FROM deps AS test
COPY . .
CMD ["sh", "-c", "npm run lint && npm run build && npm test"]

FROM deps AS build
ARG VITE_APP_URL
ARG VITE_AUTH_URL
ARG VITE_API_URL
COPY . .
RUN npm run build

# Producción: solo los estáticos, servidos por nginx sin privilegios en 8080.
FROM nginxinc/nginx-unprivileged:1.27-alpine AS prod
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
