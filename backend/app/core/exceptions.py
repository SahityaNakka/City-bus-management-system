from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError


class AppException(Exception):
    """Base application exception mapped to HTTP responses."""

    def __init__(
        self,
        detail: str,
        status_code: int = status.HTTP_400_BAD_REQUEST,
        code: str = "app_error",
    ) -> None:
        self.detail = detail
        self.status_code = status_code
        self.code = code
        super().__init__(detail)


class NotFoundException(AppException):
    def __init__(self, detail: str = "Resource not found", code: str = "not_found") -> None:
        super().__init__(detail=detail, status_code=status.HTTP_404_NOT_FOUND, code=code)


class ConflictException(AppException):
    def __init__(self, detail: str = "Resource conflict", code: str = "conflict") -> None:
        super().__init__(detail=detail, status_code=status.HTTP_409_CONFLICT, code=code)


class ValidationException(AppException):
    def __init__(
        self,
        detail: str = "Validation error",
        code: str = "validation_error",
    ) -> None:
        super().__init__(
            detail=detail,
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            code=code,
        )


class UnauthorizedException(AppException):
    def __init__(
        self,
        detail: str = "Could not validate credentials",
        code: str = "unauthorized",
    ) -> None:
        super().__init__(detail=detail, status_code=status.HTTP_401_UNAUTHORIZED, code=code)


class ForbiddenException(AppException):
    def __init__(
        self,
        detail: str = "Insufficient permissions to perform this action",
        code: str = "forbidden",
    ) -> None:
        super().__init__(detail=detail, status_code=status.HTTP_403_FORBIDDEN, code=code)


def register_exception_handlers(app: FastAPI) -> None:
    """Register global exception handlers on the FastAPI instance."""

    @app.exception_handler(AppException)
    async def app_exception_handler(_request: Request, exc: AppException) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail, "code": exc.code},
        )

    @app.exception_handler(IntegrityError)
    async def integrity_exception_handler(_request: Request, _exc: IntegrityError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={
                "detail": "Operation conflicts with existing or referenced records.",
                "code": "conflict",
            },
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_request: Request, _exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": "An unexpected error occurred", "code": "internal_error"},
        )
