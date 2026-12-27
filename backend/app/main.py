"""QuoteCompare AI — FastAPI Application Entrypoint."""
from __future__ import annotations

import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api import auth_org, comparisons, resources
from app.core.config import settings
from app.db.database import Base, SessionLocal, engine
from app.services.ai_provider import get_ai_status
from app.services.industry_templates import ensure_system_templates


# Lightweight sliding-window rate limiter per client IP
_RATE_BUCKETS: dict[str, deque] = defaultdict(deque)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        ensure_system_templates(db)
        if settings.DEMO_MODE:
            from app.seed.seed_data import seed_demo_environment
            seed_demo_environment(db)
    finally:
        db.close()
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title="QuoteCompare AI API",
        version=settings.APP_VERSION,
        description="AI-powered supplier quotation comparison and procurement intelligence SaaS backend.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS + ["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def rate_limit_middleware(request: Request, call_next):
        if request.url.path.startswith("/api/"):
            ip = request.client.host if request.client else "unknown"
            now = time.time()
            dq = _RATE_BUCKETS[ip]
            while dq and now - dq[0] > 60:
                dq.popleft()
            if len(dq) >= settings.RATE_LIMIT_PER_MINUTE:
                return JSONResponse(status_code=429, content={"detail": "Rate limit exceeded. Please try again shortly."})
            dq.append(now)
        return await call_next(request)

    app.include_router(auth_org.router, prefix="/api/v1")
    app.include_router(comparisons.router, prefix="/api/v1")
    app.include_router(resources.router, prefix="/api/v1")

    @app.get("/api/v1/health")
    def health():
        return {
            "status": "ok",
            "app": settings.APP_NAME,
            "version": settings.APP_VERSION,
            "demo_mode": settings.DEMO_MODE,
            "ai": get_ai_status(),
        }

    return app


app = create_app()
