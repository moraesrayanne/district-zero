# Build context is the repository root: docker build -f apps/web/Dockerfile .

FROM node:26-slim AS build
WORKDIR /app
# The lefthook postinstall would try to install Git hooks in a tree without .git.
ENV LEFTHOOK=0

COPY package.json yarn.lock .yarnrc.yml tsconfig.base.json ./
COPY .yarn/releases .yarn/releases
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY apps/controller/package.json apps/controller/
COPY packages/shared/package.json packages/shared/
RUN yarn install --immutable

COPY packages/shared packages/shared
COPY apps/web apps/web
RUN yarn workspace @dz/web build

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
RUN caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
COPY --from=build /app/apps/web/dist /srv
