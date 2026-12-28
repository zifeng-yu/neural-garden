import logging
from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException

from src.config.logging_config import setup_logging

from .common import ApplicationError
from .graph_api import graph_service
from .graph_api.graph_api import router as graph_router
from .library_api.library_api import router as library_router
from .reader_api.reader_api import router as reader_router
from .search_api.search_api import router as search_router
from .settings_api.settings_api import router as settings_router

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app):
    setup_logging()
    app.state.graph_snapshot = None
    snapshot = graph_service.initialize_graph()
    app.state.graph_snapshot = snapshot
    try:
        yield {"graph_snapshot": snapshot}
    finally:
        app.state.graph_snapshot = None


class ErrorResponse(BaseModel):
    code: str
    message: str
    requestId: str


app = FastAPI(
    title="Neural Garden V5",
    lifespan=lifespan,
    responses={status: {"model": ErrorResponse} for status in (404, 409, 422, 500)},
)


def error_response(request, status, code, message):
    return JSONResponse(
        status_code=status,
        content={
            "code": code,
            "message": message,
            "requestId": request.state.request_id,
        },
    )


@app.middleware("http")
async def request_context(request: Request, call_next):
    request.state.request_id = str(uuid4())
    try:
        response = await call_next(request)
    except Exception:
        logger.exception("API request failed requestId=%s", request.state.request_id)
        response = error_response(
            request, 500, "internal_error", "服务执行失败，请稍后重试"
        )
    response.headers["X-Request-ID"] = request.state.request_id
    return response


@app.exception_handler(ApplicationError)
async def application_error(request: Request, exc: ApplicationError):
    return error_response(request, exc.status, exc.code, exc.message)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    return error_response(request, 422, "invalid_parameters", "请求参数不合法")


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    return error_response(request, exc.status_code, "http_error", str(exc.detail))


for router in (
    settings_router,
    search_router,
    library_router,
    reader_router,
    graph_router,
):
    app.include_router(router)
