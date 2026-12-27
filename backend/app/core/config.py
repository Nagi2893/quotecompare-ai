"""Application configuration loaded from environment variables."""
from __future__ import annotations

import os
import secrets
from pathlib import Path
from typing import List


BASE_DIR = Path(__file__).resolve().parents[2]
DATA_DIR = BASE_DIR / "data"
STORAGE_DIR = Path(os.getenv("STORAGE_DIR", str(BASE_DIR / "storage")))
UPLOAD_DIR = STORAGE_DIR / "uploads"
REPORTS_DIR = Path(os.getenv("REPORTS_DIR", str(STORAGE_DIR / "reports")))
SAMPLES_DIR = BASE_DIR / "sample_quotations"

for _d in (DATA_DIR, STORAGE_DIR, UPLOAD_DIR, REPORTS_DIR, SAMPLES_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def _get_bool(name: str, default: bool = False) -> bool:
    val = os.getenv(name)
    if val is None:
        return default
    return val.strip().lower() in ("1", "true", "yes", "on")


class Settings:
    APP_NAME: str = "QuoteCompare AI"
    APP_VERSION: str = "1.0.0"
    APP_ENV: str = os.getenv("APP_ENV", "development")
    DEMO_MODE: bool = _get_bool("DEMO_MODE", True)

    # Persistent local secret fallback so restart doesn't invalidate dev tokens unexpectedly
    _secret_file = DATA_DIR / ".jwt_secret"
    if os.getenv("SECRET_KEY"):
        SECRET_KEY: str = os.environ["SECRET_KEY"]
    elif _secret_file.exists():
        SECRET_KEY = _secret_file.read_text().strip()
    else:
        SECRET_KEY = secrets.token_hex(32)
        _secret_file.write_text(SECRET_KEY)

    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "720"))
    SIGNED_URL_EXPIRE_SECONDS: int = int(os.getenv("SIGNED_URL_EXPIRE_SECONDS", "900"))

    DATABASE_URL: str = os.getenv("DATABASE_URL", f"sqlite:///{DATA_DIR / 'quotecompare.db'}")

    CORS_ORIGINS: List[str] = [
        o.strip()
        for o in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:8000",
        ).split(",")
        if o.strip()
    ]

    MAX_UPLOAD_SIZE_MB: int = int(os.getenv("MAX_UPLOAD_SIZE_MB", "20"))
    MAX_UPLOAD_SIZE_BYTES: int = MAX_UPLOAD_SIZE_MB * 1024 * 1024
    MAX_FILES_PER_COMPARISON: int = int(os.getenv("MAX_FILES_PER_COMPARISON", "15"))
    RATE_LIMIT_PER_MINUTE: int = int(os.getenv("RATE_LIMIT_PER_MINUTE", "240"))

    AI_PROVIDER: str = os.getenv("AI_PROVIDER", "deterministic").lower()
    OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "")
    OPENAI_MODEL: str = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
    ANTHROPIC_API_KEY: str = os.getenv("ANTHROPIC_API_KEY", "")
    ANTHROPIC_MODEL: str = os.getenv("ANTHROPIC_MODEL", "claude-3-5-sonnet-latest")

    SUPABASE_URL: str = os.getenv("SUPABASE_URL", "")
    SUPABASE_STORAGE_BUCKET: str = os.getenv("SUPABASE_STORAGE_BUCKET", "quotation-documents")

    N8N_WEBHOOK_URL: str = os.getenv("N8N_WEBHOOK_URL", "")
    N8N_WEBHOOK_SECRET: str = os.getenv("N8N_WEBHOOK_SECRET", "")

    BILLING_ENABLED: bool = _get_bool("BILLING_ENABLED", False)
    RAZORPAY_KEY_ID: str = os.getenv("RAZORPAY_KEY_ID", "")
    STRIPE_SECRET_KEY: str = os.getenv("STRIPE_SECRET_KEY", "")

    TESSERACT_CMD: str = os.getenv("TESSERACT_CMD", "tesseract")

    PLAN_LIMITS = {
        "free": {
            "name": "Free",
            "price_inr": 0,
            "monthly_comparisons": 3,
            "max_quotes": 5,
            "excel_export": False,
            "pdf_export": True,
            "history_intelligence": False,
            "team_access": False,
        },
        "professional": {
            "name": "Professional",
            "price_inr": 999,
            "monthly_comparisons": 30,
            "max_quotes": 10,
            "excel_export": True,
            "pdf_export": True,
            "history_intelligence": True,
            "team_access": False,
        },
        "business": {
            "name": "Business",
            "price_inr": 2999,
            "monthly_comparisons": 100,
            "max_quotes": 15,
            "excel_export": True,
            "pdf_export": True,
            "history_intelligence": True,
            "team_access": True,
        },
        "enterprise": {
            "name": "Enterprise",
            "price_inr": None,
            "monthly_comparisons": 9999,
            "max_quotes": 50,
            "excel_export": True,
            "pdf_export": True,
            "history_intelligence": True,
            "team_access": True,
        },
    }

    @property
    def active_ai_mode(self) -> str:
        if self.AI_PROVIDER == "openai" and self.OPENAI_API_KEY:
            return "live_llm"
        if self.AI_PROVIDER == "gemini" and self.GEMINI_API_KEY:
            return "live_llm"
        if self.AI_PROVIDER == "anthropic" and self.ANTHROPIC_API_KEY:
            return "live_llm"
        return "deterministic_demo"


settings = Settings()
