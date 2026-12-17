FROM node:22-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ARG TERRAFORGE_API_ORIGIN=http://api:8000
ARG NEXT_PUBLIC_TERRAFORGE_WS_ORIGIN=ws://127.0.0.1:8000
ENV TERRAFORGE_API_ORIGIN=$TERRAFORGE_API_ORIGIN NEXT_PUBLIC_TERRAFORGE_WS_ORIGIN=$NEXT_PUBLIC_TERRAFORGE_WS_ORIGIN
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
RUN npm ci
COPY apps/web apps/web
RUN npm run build && chown -R node:node /app/apps/web/.next
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "apps/web", "--hostname", "0.0.0.0"]
