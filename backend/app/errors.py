from typing import Any

from fastapi import HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        self.status = status
        self.code = code
        self.message = message
        self.details = details if details is not None else {}
        super().__init__(message)


def error_response(status: int, code: str, message: str, details: dict | None = None) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"code": code, "message": message, "details": details if details is not None else {}}})


async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
    return error_response(exc.status, exc.code, exc.message, exc.details)


async def http_error_handler(request: Request, exc: HTTPException) -> JSONResponse:
    if exc.status_code == 404:
        return error_response(404, "ROUTE_NOT_FOUND", f"No route for {request.url.path}")
    if exc.status_code == 405:
        return error_response(405, "METHOD_NOT_ALLOWED", "Method not allowed")
    return error_response(exc.status_code, "INVALID_REQUEST_PARAM", str(exc.detail))


async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    locs = [e.get("loc", ()) for e in exc.errors()]
    is_param = any(loc and loc[0] in ("query", "path", "header") for loc in locs)
    if is_param:
      return error_response(
          400,
          "INVALID_REQUEST_PARAM",
          "Invalid request parameter",
          {"errors": _safe_errors(exc.errors())},
      )
    return error_response(422, "INVALID_REQUEST_BODY", "Invalid request body", {"errors": _safe_errors(exc.errors())})


def _safe_errors(errors: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{"loc": list(item.get("loc", ())), "msg": item.get("msg", "Invalid value")} for item in errors]


async def unexpected_error_handler(request: Request, exc: Exception) -> JSONResponse:
    return error_response(500, "INTERNAL_ERROR", "Internal server error")
