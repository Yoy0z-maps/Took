import uuid
from functools import lru_cache
from typing import Annotated

import jwt
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.concurrency import run_in_threadpool

from app.core.config import Settings, get_settings
from app.core.errors import DomainError

_bearer = HTTPBearer(auto_error=False)


@lru_cache
def _jwks(url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(url)


def verify_token(token: str, settings: Settings) -> uuid.UUID:
    jwks_url, issuer = settings.jwks_url, settings.jwt_issuer
    if settings.supabase_url and not settings.jwt_secret:
        issuer = f"{settings.supabase_url.rstrip('/')}/auth/v1"
        jwks_url = f"{issuer}/.well-known/jwks.json"
    if jwks_url:
        key, algorithms = (
            _jwks(jwks_url).get_signing_key_from_jwt(token).key,
            [
                "ES256",
                "RS256",
            ],
        )
    elif settings.jwt_secret:
        key, algorithms = settings.jwt_secret, ["HS256"]
    else:
        raise RuntimeError("SUPABASE_PROJECT_URL 또는 TOOK_JWT_SECRET이 필요합니다.")
    claims = jwt.decode(
        token,
        key,
        algorithms=algorithms,
        audience=settings.jwt_audience,
        issuer=issuer or None,
        options={"require": ["exp", "sub"]},
    )
    return uuid.UUID(claims["sub"])


async def current_user_id(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> uuid.UUID:
    unauthenticated = DomainError(401, "UNAUTHENTICATED", "로그인이 필요해요.")
    if credentials is None:
        raise unauthenticated
    try:
        return await run_in_threadpool(verify_token, credentials.credentials, get_settings())
    except (jwt.PyJWTError, ValueError) as e:
        raise unauthenticated from e


CurrentUser = Annotated[uuid.UUID, Depends(current_user_id)]
