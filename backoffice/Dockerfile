# Build from repository root: docker build -f backoffice/Dockerfile .
FROM node:24-alpine AS deps
WORKDIR /workspace/backoffice
COPY backoffice/package.json backoffice/package-lock.json ./
RUN npm ci

FROM deps AS source
COPY packages /workspace/packages
COPY backoffice /workspace/backoffice

FROM source AS test
CMD ["sh", "-c", "npm run lint && npm run build && npm test"]

FROM source AS build
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS prod
COPY backoffice/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/backoffice/dist /usr/share/nginx/html
EXPOSE 8080
