"""Projects API. CRUD, merge, duplicate, archive, restore."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from app.api.schemas import ProjectCreate, ProjectUpdate, err, ok
from app.services.project_manager import ProjectManager

router = APIRouter(prefix="/api/projects", tags=["projects"])


class BackupTargetCreate(BaseModel):
    volume_uuid: str
    volume_label: str | None = None
    subpath: str = "KontentManager"


@router.get("")
async def list_projects(include_archived: bool = False, include_deleted: bool = False) -> dict[str, Any]:
    svc = ProjectManager()
    rows = await svc.list_projects(include_archived=include_archived, include_deleted=include_deleted)
    return ok([r.model_dump(mode="json") for r in rows])


@router.get("/{project_id}")
async def get_project(project_id: str) -> dict[str, Any]:
    row = await ProjectManager().get(project_id)
    if row is None:
        return err("PROJECT_NOT_FOUND", "projet introuvable")
    return ok(row.model_dump(mode="json"))


@router.post("")
async def create_project(payload: ProjectCreate) -> dict[str, Any]:
    svc = ProjectManager()
    row = await svc.create(payload)
    return ok(row.model_dump(mode="json"))


@router.patch("/{project_id}")
async def update_project(project_id: str, payload: ProjectUpdate) -> dict[str, Any]:
    svc = ProjectManager()
    row = await svc.update(project_id, payload)
    if row is None:
        return err("PROJECT_NOT_FOUND", "projet introuvable")
    return ok(row.model_dump(mode="json"))


@router.delete("/{project_id}")
async def soft_delete(project_id: str) -> dict[str, Any]:
    svc = ProjectManager()
    ok_ = await svc.soft_delete(project_id)
    return ok({"deleted": ok_})


@router.post("/{project_id}/restore")
async def restore(project_id: str) -> dict[str, Any]:
    svc = ProjectManager()
    ok_ = await svc.restore(project_id)
    return ok({"restored": ok_})


@router.post("/{source_id}/merge-into/{target_id}")
async def merge_into(source_id: str, target_id: str) -> dict[str, Any]:
    svc = ProjectManager()
    result = await svc.merge(source_id, target_id)
    return ok(result)


@router.post("/{project_id}/duplicate")
async def duplicate(project_id: str) -> dict[str, Any]:
    svc = ProjectManager()
    row = await svc.duplicate(project_id)
    return ok(row.model_dump(mode="json"))


def _backup_target_dict(row: Any) -> dict[str, Any]:
    return {
        "project_id": row.project_id,
        "volume_uuid": row.volume_uuid,
        "volume_label": row.volume_label,
        "subpath": row.subpath,
    }


@router.get("/{project_id}/backup-target")
async def get_backup_target(project_id: str) -> dict[str, Any]:
    row = await ProjectManager().get_backup_target(project_id)
    return ok(_backup_target_dict(row) if row else None)


@router.put("/{project_id}/backup-target")
async def set_backup_target(project_id: str, payload: BackupTargetCreate) -> dict[str, Any]:
    svc = ProjectManager()
    row = await svc.set_backup_target(
        project_id, payload.volume_uuid, payload.volume_label, payload.subpath
    )
    return ok(_backup_target_dict(row))


@router.delete("/{project_id}/backup-target")
async def clear_backup_target(project_id: str) -> dict[str, Any]:
    await ProjectManager().clear_backup_target(project_id)
    return ok({"cleared": True})
