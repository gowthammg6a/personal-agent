FROM node:24-bookworm-slim AS web
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend ./frontend
RUN npm run build

FROM python:3.12-slim-bookworm
ENV APP_ENV=production PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN python -m pip install --disable-pip-version-check --no-cache-dir -r requirements.txt && python -m pip check \
    && useradd --no-create-home --uid 10001 --shell /usr/sbin/nologin agent
COPY backend ./backend
COPY scripts ./scripts
COPY supabase/migrations ./supabase/migrations
COPY --from=web /build/frontend/dist ./frontend/dist
USER 10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=6s --start-period=20s --retries=3 CMD ["python","-c","from urllib.request import urlopen; assert urlopen('http://127.0.0.1:8000/api/health',timeout=4).status == 200"]
CMD ["python","-m","uvicorn","backend.main:app","--host","0.0.0.0","--port","8000","--workers","1","--no-access-log","--no-proxy-headers"]
