FROM node:22-bookworm-slim AS build
WORKDIR /opt/palimpsest
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm test && npm prune --omit=dev
FROM node:22-bookworm-slim
# The running service needs only node, so patch the system and drop npm and yarn.
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules /opt/yarn* /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn*
WORKDIR /opt/palimpsest
COPY --from=build /opt/palimpsest/node_modules node_modules
COPY --from=build /opt/palimpsest/dist dist
COPY --from=build /opt/palimpsest/public public
COPY data data
COPY scripts scripts
ENV HOST=0.0.0.0
USER node
EXPOSE 3000
CMD ["node","dist/main.js"]
