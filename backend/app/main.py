from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api.routes import router
from app.core.errors import DomainError

app = FastAPI(title="Took! API", version="0.1.0")
app.include_router(router)


@app.exception_handler(DomainError)
async def handle_domain_error(_: Request, e: DomainError) -> JSONResponse:
    return JSONResponse({"error": {"code": e.code, "message": e.message}}, status_code=e.status)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
