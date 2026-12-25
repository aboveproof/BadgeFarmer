FROM node:22-alpine

WORKDIR /app

COPY index.mjs ./index.mjs

RUN mkdir -p /data && chown -R node:node /app /data

USER node

ENV NODE_ENV=production
ENV DATA_DIR=/data

VOLUME ["/data"]

STOPSIGNAL SIGTERM

CMD ["node", "index.mjs"]
