"""Pydantic I/O schemas for the REST API."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class ApiError(BaseModel):
    code: str
    message: str
    details: Any | None = None


class ApiResponse(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)
    data: Any | None = None
    error: ApiError | None = None


class ClientOut(BaseModel):
    id: str
    name: str
    slug: str
    created_at: datetime


class ClientCreate(BaseModel):
    name: str = Field(min_length=1, max_length=128)


class ProjectOut(BaseModel):
    id: str
    name: str
    slug: str
    client_id: str | None = None
    status: str
    color_hex: str | None = None
    description: str | None = None
    start_date: date | None = None
    compression_policy_id: str | None = None
    created_at: datetime
    deleted_at: datetime | None = None


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    client_id: str | None = None
    color_hex: str | None = None
    description: str | None = None
    start_date: date | None = None
    compression_policy_id: str | None = None


class ProjectUpdate(BaseModel):
    """Partial update: a field left out is untouched, a field sent as null is cleared."""

    name: str | None = Field(default=None, min_length=1, max_length=128)
    client_id: str | None = None
    color_hex: str | None = None
    description: str | None = None
    start_date: date | None = None
    compression_policy_id: str | None = None
    # "deleted" is reached only through DELETE, which also stamps deleted_at.
    status: Literal["active", "archived"] | None = None


class CardOut(BaseModel):
    volume_uuid: str
    volume_name: str | None = None
    device_model: str | None = None
    filesystem: str | None = None
    size_bytes: int | None = None
    mount_point: str | None = None
    mapped_project_id: str | None = None


class MappingCreate(BaseModel):
    volume_uuid: str
    project_id: str
    volume_name: str | None = None
    device_model: str | None = None
    notes: str | None = None


class DetectResult(BaseModel):
    level: int
    score: int
    project_id: str | None = None
    candidates: list[dict[str, Any]] = Field(default_factory=list)


class FileOut(BaseModel):
    id: str
    project_id: str
    original_name: str
    dest_path: str
    size_bytes: int
    content_hash: str
    file_category: str | None = None
    mime_type: str | None = None
    camera_make: str | None = None
    camera_model: str | None = None
    capture_date: datetime | None = None
    duration_sec: float | None = None
    width: int | None = None
    height: int | None = None
    gps_lat: float | None = None
    gps_lng: float | None = None
    is_compressed: int = 0
    protected: int = 0
    codec: str | None = None
    recommended_preset: str | None = None
    ingested_at: datetime


def ok(data: Any) -> dict[str, Any]:
    return {"data": data, "error": None}


def err(code: str, message: str, details: Any | None = None) -> dict[str, Any]:
    return {"data": None, "error": {"code": code, "message": message, "details": details}}
