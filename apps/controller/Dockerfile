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
# Node needs "type": "module" next to the ESM bundle. The controller's own package.json would
# bring its dependency list along, so the image gets this one-line file instead.
RUN printf '{"type":"module"}\n' > apps/controller/dist/package.json

FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app

# esbuild bundles zod and @dz/shared, and the controller has no native modules, so the image
# needs no node_modules. Nothing in it installs packages either: this is the one container that
# talks to the Docker socket.
RUN rm -rf /usr/local/lib/node_modules \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
    /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*

COPY --from=build /app/apps/controller/dist/main.js /app/apps/controller/dist/main.js.map /app/apps/controller/dist/package.json dist/

# The node user is UID/GID 1000, the same as the game's pz user (architecture risk 2). The
# group that owns the Docker socket comes from the compose file (group_add).
USER node
# The heap limit sits well under mem_limit (128m), so a burst of log lines makes the garbage
# collector work harder instead of the kernel killing the container.
CMD ["node", "--max-old-space-size=64", "--enable-source-maps", "dist/main.js"]
