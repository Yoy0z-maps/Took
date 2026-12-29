from datetime import date
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="TOOK_", env_file=("../.env", ".env"), extra="ignore"
    )

    database_url: str = "postgresql+asyncpg://took:took@localhost:55432/took"
    jwt_secret: str = ""
    jwks_url: str = ""
    jwt_issuer: str = ""
    jwt_audience: str = "authenticated"
    storage_dir: Path = Path("var/drawings")

    # 1번 제시어의 날짜(한국 기준). 이후 하루에 한 번호씩 늘어나고, 새 그룹은 만든 날의 번호에서
    # 시작한다. 정식 출시 때 출시일로 바꾼다.
    first_prompt_date: date = date(2026, 12, 28)

    # 프로젝트 루트 .env에 적힌 이름을 그대로 읽는다.
    openai_api_key: str = Field("", validation_alias="OPENAI_API")
    supabase_url: str = Field("", validation_alias="SUPABASE_PROJECT_URL")

    prompt_model: str = "gpt-6.2-sol"


@lru_cache
def get_settings() -> Settings:
    return Settings()
