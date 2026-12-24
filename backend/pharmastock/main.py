import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from . import __version__
from .config import get_settings
from .db import engine
from .routers import auth, catalog, company, customers, inventory, money, public, purchases, reports, sales

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
settings = get_settings()

app = FastAPI(
    title="PharmaStock API",
    version=__version__,
    description="Counter sales, batches and expiry, purchases, short book and reports for pharmacies.",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    if request.url.path.startswith("/api/") and request.url.path != "/api/docs":
        response.headers.setdefault("Cache-Control", "no-store")
    return response


for module in (auth, company, catalog, purchases, sales, customers, inventory, money, reports, public):
    app.include_router(module.router)


@app.get("/api/health", tags=["meta"])
def health():
    with engine.connect() as conn:
        conn.execute(text("select 1"))
    return {"status": "ok", "version": __version__}


@app.head("/api/health", include_in_schema=False)
def health_head():
    """Load balancers and uptime checks often probe with HEAD."""
    return health()
