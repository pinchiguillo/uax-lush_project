# Build from repository root: docker build -f app/Dockerfile . (requires shared/)
FROM node:24-alpine AS deps
WORKDIR /workspace/app
COPY app/package.json app/package-lock.json ./
RUN npm ci

FROM deps AS source
COPY shared/ /workspace/shared/
COPY app /workspace/app

FROM source AS test
CMD ["sh", "-c", "npm run lint && npm run build && npm test"]

FROM source AS build
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS prod
COPY app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/app/dist /usr/share/nginx/html
EXPOSE 8080
