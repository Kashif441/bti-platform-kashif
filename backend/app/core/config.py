from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    # Database
    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: int = 5433
    POSTGRES_DB: str = "bti"
    POSTGRES_USER: str = "bti_app"
    POSTGRES_PASSWORD: str = "bti_secret_123"

    @property
    def DATABASE_URL(self) -> str:
        return (
            f"postgresql://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    # RabbitMQ
    RABBITMQ_URL: str = "amqp://guest:guest@localhost:5672/"

    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"

    # Auth - must be overridden in .env; application refuses to start otherwise.
    JWT_SECRET_KEY: str = ""
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 480  # 8h - a full workday session
    JWT_REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # M4 Weights
    RISK_WEIGHT_ALPHA: float = 0.4
    RISK_WEIGHT_BETA: float = 0.3
    RISK_WEIGHT_GAMMA: float = 0.2
    RISK_WEIGHT_DELTA: float = 0.1

    # M4.2 Sigmoid
    SIGMOID_SCALE: float = 10.0
    SIGMOID_SHIFT: float = 0.5

    # M6
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SLACK_WEBHOOK_URL: str = ""
    ALERT_ESCALATION_MINUTES: int = 10
    AUTO_SUSPEND_MINUTES: int = 10

    # M9
    AWS_ACCESS_KEY_ID: str = ""
    AWS_SECRET_ACCESS_KEY: str = ""
    AWS_BUCKET_NAME: str = ""
    AWS_REGION: str = "eu-west-1"

    # Agent token HMAC secret - required for provisioning and validation.
    # Must be at least 32 characters. Change this in production.
    DB_HMAC_SECRET: str = ""

    # Security improvements
    FRONTEND_URL: str = "http://localhost:5173"
    HEARTBEAT_GRACE_MINUTES: int = 30
    HEARTBEAT_FORCE_LOGOUT_MINUTES: int = 60
    VAULT_TOTP_FAIL_LIMIT: int = 3
    VAULT_LOCK_MINUTES: int = 15
    AUTO_SUSPEND_ALERT_MINUTES: int = 10  # window before auto-suspend on HIGH/CRITICAL alert

    class Config:
        env_file = ".env"
        extra = "ignore"

settings = Settings()
