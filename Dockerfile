FROM hmctsprod.azurecr.io/base/node:24-alpine AS dependencies
LABEL maintainer="HMCTS Expert UI <https://github.com/hmcts>"

USER hmcts
WORKDIR /opt/app

COPY --chown=hmcts:hmcts .yarn/ ./.yarn/
COPY --chown=hmcts:hmcts package.json yarn.lock .yarnrc.yml tsconfig.json ./
COPY --chown=hmcts:hmcts api/package.json ./api/package.json

RUN node .yarn/releases/yarn-4.19.0.cjs install --immutable --mode=skip-build

FROM dependencies AS build
COPY --chown=hmcts:hmcts . .

RUN node .yarn/releases/yarn-4.19.0.cjs build

FROM hmctsprod.azurecr.io/base/node:24-alpine AS runtime
LABEL maintainer="HMCTS Expert UI <https://github.com/hmcts>"

USER hmcts
WORKDIR /opt/app

COPY --chown=hmcts:hmcts .yarn/ ./.yarn/
COPY --chown=hmcts:hmcts package.json yarn.lock .yarnrc.yml tsconfig.json ./
COPY --chown=hmcts:hmcts api/package.json ./api/package.json

RUN node .yarn/releases/yarn-4.19.0.cjs workspaces focus api --production \
  && node .yarn/releases/yarn-4.19.0.cjs cache clean

COPY --from=build --chown=hmcts:hmcts /opt/app/dist ./dist
COPY --from=build --chown=hmcts:hmcts /opt/app/config ./config
COPY --from=build --chown=hmcts:hmcts /opt/app/src/index.html ./src/index.html
COPY --from=build --chown=hmcts:hmcts /opt/app/src/assets ./src/assets

EXPOSE 3000
CMD [ "node", "--enable-source-maps", "./dist/organisation-manager/api/server.bundle.js" ]
