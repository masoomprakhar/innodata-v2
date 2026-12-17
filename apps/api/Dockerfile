FROM node:22-bookworm-slim AS node-runtime
FROM ghcr.io/astral-sh/uv:0.13.12 AS uv-runtime
FROM python:3.13-slim-bookworm

COPY --from=node-runtime /usr/local/ /usr/local/
COPY --from=uv-runtime /uv /uvx /usr/local/bin/
ARG TERRAFORGE_LEARNING=0
ENV PATH=/app/.venv/bin:$PATH PLAYWRIGHT_BROWSERS_PATH=/opt/playwright PYTHONUNBUFFERED=1 UV_LINK_MODE=copy
WORKDIR /app
COPY pyproject.toml uv.lock package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
RUN if [ "$TERRAFORGE_LEARNING" = "1" ]; then uv sync --locked --no-dev --extra learning; else uv sync --locked --no-dev; fi \
    && npm ci --omit=dev --ignore-scripts \
    && npx playwright install --with-deps chromium \
    && chmod -R a+rX /opt/playwright \
    && useradd --system --create-home --uid 10001 terraforge \
    && mkdir /data \
    && chown terraforge:terraforge /data
COPY apps/api apps/api
COPY packages packages
COPY scripts scripts
COPY docs/sample docs/sample
USER terraforge
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "apps.api.main:app", "--host", "0.0.0.0", "--port", "8000", "--timeout-graceful-shutdown", "25"]
