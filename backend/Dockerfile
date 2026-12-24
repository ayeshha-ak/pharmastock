FROM python:3.12-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

COPY pyproject.toml README.md ./
COPY pharmastock ./pharmastock
RUN pip install --no-cache-dir .
COPY alembic.ini ./
COPY migrations ./migrations

RUN useradd --create-home appuser
USER appuser

EXPOSE 8000
# Apply migrations, then serve. The worker uses the same image with a different command.
CMD ["sh", "-c", "alembic upgrade head && uvicorn pharmastock.main:app --host 0.0.0.0 --port 8000 --proxy-headers"]
