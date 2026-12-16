"""RFC 9457 Problem Details (`application/problem+json`)."""

from __future__ import annotations

from pydantic import BaseModel, Field


class FieldError(BaseModel):
    field: str = Field(description="Location of the invalid value, e.g. `query.limit`")
    message: str
    type: str | None = Field(default=None, description="Machine-readable validation error type")


class ProblemDetails(BaseModel):
    type: str = Field(description="URI identifying the problem type")
    title: str
    status: int
    code: str = Field(description="Stable machine-readable error code")
    detail: str | None = None
    instance: str | None = Field(default=None, description="Request path that caused the problem")
    request_id: str | None = None
    errors: list[FieldError] | None = None
