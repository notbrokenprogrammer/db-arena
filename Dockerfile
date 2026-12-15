FROM node:24-bookworm-slim AS deps
WORKDIR /web
ENV NEXT_TELEMETRY_DISABLED=1
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS ui
COPY web/ ./
RUN npm run build

FROM python:3.13-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 ARENA_HOST=0.0.0.0
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY arena arena
COPY --from=ui /web/out web/out
COPY web/public/course.json web/public/course.json
RUN mkdir -p /profiles && chown 10001:10001 /profiles
USER 10001:10001
EXPOSE 8000
CMD ["python", "-m", "arena"]
