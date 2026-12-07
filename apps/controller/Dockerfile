# Build context is the repository root: docker build -f apps/controller/Dockerfile .

FROM node:26-slim AS build
WORKDIR /app
# The lefthook postinstall would try to install Git hooks in a tree without .git.
ENV LEFTHOOK=0

COPY package.json yarn.lock .yarnrc.yml tsconfig.base.json ./
COPY .yarn/releases .yarn/releases
# node:26-slim ships no yarn (and no corepack): run the Yarn release versioned in the repo.
RUN chmod +x .yarn/releases/yarn-*.cjs && ln -s /app/.yarn/releases/yarn-*.cjs /usr/local/bin/yarn
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY apps/controller/package.json apps/controller/
COPY packages/shared/package.json packages/shared/
RUN yarn install --immutable

COPY packages/shared packages/shared
COPY apps/controller apps/controller
RUN yarn workspace @dz/controller build

# Production dependencies only, so the final image never carries dev tooling.
FROM node:26-slim AS prod-deps
WORKDIR /app
ENV LEFTHOOK=0

COPY package.json yarn.lock .yarnrc.yml ./
COPY .yarn/releases .yarn/releases
# node:26-slim ships no yarn (and no corepack): run the Yarn release versioned in the repo.
RUN chmod +x .yarn/releases/yarn-*.cjs && ln -s /app/.yarn/releases/yarn-*.cjs /usr/local/bin/yarn
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY apps/controller/package.json apps/controller/
COPY packages/shared/package.json packages/shared/
RUN yarn workspaces focus @dz/controller --production

FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app

# package.json carries "type": "module", which Node needs to run the ESM bundle.
COPY --chown=node:node apps/controller/package.json ./
COPY --from=prod-deps --chown=node:node /app/node_modules node_modules
COPY --from=build --chown=node:node /app/apps/controller/dist dist

# The node user is UID/GID 1000, the same as the game's pz user (architecture risk 2).
USER node
EXPOSE 3001
CMD ["node", "--enable-source-maps", "dist/main.js"]
