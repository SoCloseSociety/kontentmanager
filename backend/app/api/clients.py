"""Clients API."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app.api.schemas import ClientCreate, ok
from app.services.project_manager import ProjectManager

router = APIRouter(prefix="/api/clients", tags=["clients"])


@router.get("")
async def list_clients() -> dict[str, Any]:
    svc = ProjectManager()
    rows = await svc.list_clients()
    return ok([r.model_dump(mode="json") for r in rows])


@router.post("")
async def create_client(payload: ClientCreate) -> dict[str, Any]:
    svc = ProjectManager()
    row = await svc.create_client(payload)
    return ok(row.model_dump(mode="json"))
