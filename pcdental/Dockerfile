# Backend image, shared by Daphne (default command) and the Celery worker.
# Build from the repo root: docker build -f pcdental/Dockerfile .
FROM python:3.12-slim-trixie

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# OpenCV (pulled in by ultralytics) needs libGL and GLib at import time.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0t64 \
    && rm -rf /var/lib/apt/lists/*

# CPU-only PyTorch first, so ultralytics doesn't pull the much larger CUDA build.
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch==2.11.0 torchvision==0.26.0

COPY requirements-base.txt requirements.txt /tmp/requirements/
RUN pip install -r /tmp/requirements/requirements.txt

RUN useradd --create-home --uid 1000 app
WORKDIR /app
COPY --chown=app:app pcdental/ ./
RUN mkdir -p media logs models static && chown app:app . media logs models static
USER app

# settings.py needs these to import; the values are placeholders used only by collectstatic.
RUN SECRET_KEY=collectstatic-placeholder DB_NAME=x DB_USER=x DB_PASSWORD=x DB_HOST=x DB_PORT=5432 \
    python manage.py collectstatic --noinput

EXPOSE 8000
CMD ["sh", "-c", "python manage.py migrate --noinput && exec daphne -b 0.0.0.0 -p 8000 mysite.asgi:application"]
