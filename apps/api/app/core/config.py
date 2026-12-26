"""Configuração central da API Second Soul."""

from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", case_sensitive=True, extra="ignore")

    # App
    APP_NAME: str = "Second Soul API"
    VERSION: str = "0.1.0"
    DEBUG: bool = True
    ENVIRONMENT: Literal["dev", "staging", "prod"] = "dev"
    FRONTEND_URL: str = "http://localhost:3000"  # <- faltava na spec; main.py quebrava sem isto

    # Database
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/secondsoul"

    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"

    # Auth
    SECRET_KEY: str = "change-me-in-production"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 30  # 30 dias: produto de uso espaçado, não app de banco
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    ALGORITHM: str = "HS256"
    # e-mails com poder de admin (painel de vínculos e liberação pós-morte),
    # separados por vírgula. Vazio por padrão: defina ADMIN_EMAILS no ambiente.
    ADMIN_EMAILS: str = ""
    # cortesias: acesso liberado sem pagar, até uma data, por e-mail. Formato:
    # "email:AAAA-MM-DD, outro@x.com:AAAA-MM-DD". Lido em auth.has_access —
    # a pessoa se cadastra normalmente e entra como se tivesse plano ativo até
    # a data. Vazio por padrão.
    COMP_ACCESS: str = ""

    # AWS
    AWS_REGION: str = "us-east-1"
    S3_BUCKET_CONTENT: str = "secondsoul-content"
    S3_BUCKET_MODELS: str = "secondsoul-models"

    # AI Providers
    GROQ_API_KEY: str = ""
    # IMPORTANTE: llama3-70b-8192 foi DESCOMISSIONADO na Groq (retorna 400).
    # llama-3.3-70b-versatile também está em depreciação (jun/2026).
    # Default seguro atual: gpt-oss-120b (open-weight, produção). Troque via .env.
    GROQ_MODEL: str = "openai/gpt-oss-120b"
    ELEVENLABS_API_KEY: str = ""
    # Modelo de síntese. multilingual_v2 = qualidade (pt-BR); turbo_v2_5 = mais
    # barato e rápido para conversa. Troque via ambiente conforme o custo.
    ELEVENLABS_MODEL: str = "eleven_multilingual_v2"
    ELEVENLABS_BASE_URL: str = "https://api.elevenlabs.io"
    # Parâmetros de síntese. stability ~0.5 = consistente entre uma fala e outra
    # (baixo demais fica instável: uma hora sai perfeito, outra desliza o sotaque).
    # similarity 0.8 gruda na amostra sem artefato. Ajustáveis por ambiente.
    ELEVENLABS_STABILITY: float = 0.5
    ELEVENLABS_SIMILARITY: float = 0.8
    ELEVENLABS_STYLE: float = 0.0
    OPENAI_API_KEY: str = ""

    # Blockchain
    STELLAR_NETWORK: str = "testnet"
    STELLAR_HORIZON_URL: str = "https://horizon-testnet.stellar.org"

    # Pricing (BRL) — em centavos para o Stripe
    PREMIUM_MONTH_CENTS: int = 2900     # R$ 29/mês
    PREMIUM_YEAR_CENTS: int = 33000     # R$ 330/ano
    HERANCA_CENTS: int = 678000         # R$ 6.780 pagamento único
    CURRENCY: str = "brl"

    # Stripe (modo teste até lançar). Defina as chaves no ambiente do Railway.
    STRIPE_SECRET_KEY: str = ""         # sk_test_... (ou sk_live_... na produção)
    STRIPE_WEBHOOK_SECRET: str = ""     # whsec_...

    # Limits
    FREEMIUM_INTERACTIONS_MONTHLY: int = 50
    MAX_CONTENT_SIZE_MB: int = 500
    MAX_FAMILY_MEMBERS: int = 20


settings = Settings()
