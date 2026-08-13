from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    app_name: str = "Resource Planner"
    database_url: str = "sqlite:///./resource_planner.db"
    secret_key: str = "change-me-in-production"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 600

    azure_tenant_id: str = ""
    azure_client_id: str = ""

    class Config:
        env_file = ".env"


settings = Settings()
