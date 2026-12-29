# syntax=docker/dockerfile:1
# FastAPI backend. Build from the REPOSITORY ROOT so requirements.txt is in context:
#   docker build -f f1_project/backend/Dockerfile -t f1-backend .
FROM python:3.13-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Dependencies first so the layer is cached while only app code changes.
COPY requirements.txt ./
RUN pip install -r requirements.txt

# Application code, static JSON data and local fallback models (.pkl are git-ignored
# but must ship in the image; season forecast downloads newer ones from Supabase).
COPY f1_project/backend/ ./

# Non-root runtime user; /app/cache_fastf1 is the FastF1 disk cache (mount a volume).
RUN groupadd --system app && useradd --system --gid app --home-dir /app app \
    && mkdir -p /app/cache_fastf1 \
    && chown -R app:app /app
USER app

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/', timeout=3).status == 200 else 1)"

# Single worker: per-process rate limits / TTL caches in core.request_controls are in-memory.
# main:app is already wrapped in CORSMiddleware; origins come from ALLOWED_ORIGINS / FRONTEND_URL.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
