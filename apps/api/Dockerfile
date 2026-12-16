# syntax=docker/dockerfile:1
# PromptOS backend image: used by the `migrate`, `api` and `worker` services.

FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# --- dependencies (cached until pyproject.toml or requirements.lock change) ---
FROM base AS builder
RUN python -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH
WORKDIR /build
COPY pyproject.toml requirements.lock ./
RUN python -c "import tomllib; print('\n'.join(tomllib.load(open('pyproject.toml', 'rb'))['project']['dependencies']))" > requirements.txt \
 && pip install -r requirements.txt -c requirements.lock

# --- runtime ---
FROM base AS runtime
ENV PATH=/opt/venv/bin:$PATH \
    PYTHONPATH=/app
RUN groupadd --gid 1000 promptos \
 && useradd --uid 1000 --gid promptos --no-create-home --shell /usr/sbin/nologin promptos
WORKDIR /app
COPY --from=builder /opt/venv /opt/venv
COPY alembic.ini ./
COPY alembic ./alembic
COPY app ./app
USER promptos
EXPOSE 8000
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", \
     "--proxy-headers", "--forwarded-allow-ips", "*", "--no-access-log"]
