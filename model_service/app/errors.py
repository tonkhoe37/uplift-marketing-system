"""Lỗi chuẩn {"error": {"code", "message", "details"}} và ghi đè mọi lỗi mặc định của FastAPI."""
from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("uplift.errors")


class ApiErr(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        super().__init__(message)
        self.status, self.code, self.message, self.details = status, code, message, details or {}


def error_response(status: int, code: str, message: str, details: dict | None = None) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"code": code, "message": message,
                                                               "details": details or {}}})


HTTP_CODE_NAMES = {404: "ROUTE_NOT_FOUND", 405: "METHOD_NOT_ALLOWED", 415: "UNSUPPORTED_MEDIA_TYPE",
                   413: "BATCH_TOO_LARGE", 422: "INVALID_REQUEST_BODY"}


def register(app: FastAPI) -> None:
    @app.exception_handler(ApiErr)
    async def _api_err(_: Request, e: ApiErr):
        return error_response(e.status, e.code, e.message, e.details)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, e: StarletteHTTPException):
        code = HTTP_CODE_NAMES.get(e.status_code, "INTERNAL_ERROR" if e.status_code >= 500 else "INVALID_REQUEST_BODY")
        msg = {404: "Route not found", 405: "Method not allowed"}.get(e.status_code, str(e.detail))
        return error_response(e.status_code, code, msg)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, e: RequestValidationError):
        return error_response(422, "INVALID_REQUEST_BODY", "Request body is invalid")

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, e: Exception):
        log.exception("Unexpected error")
        return error_response(500, "INTERNAL_ERROR", "Unexpected server error")
