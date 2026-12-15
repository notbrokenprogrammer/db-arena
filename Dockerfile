FROM python:3.13-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 ARENA_HOST=0.0.0.0
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY arena arena
COPY docs docs
RUN mkdir -p /profiles && chown 10001:10001 /profiles
USER 10001:10001
EXPOSE 8000
CMD ["python", "-m", "arena"]
