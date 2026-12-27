"""Projects, clients, mappings. The fluidity hinges on this service.

Policy:
- Soft delete with 30-day trash. Restore is free.
- Slug collisions auto-suffix (-2, -3, ...).
- Merge copies mappings + files into target, soft-deletes source, audit-logged.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.schemas import (
    ClientCreate,
    ClientOut,
    MappingCreate,
    ProjectCreate,
    ProjectOut,
    ProjectUpdate,
)
from app.core.errors import (
    ClientNotFoundError,
    ConflictError,
    ProjectNotFoundError,
    SlugCollisionError,
)
from app.core.logger import logger
from app.db.models import CardMapping, Client, IngestedFile, Project, ProjectBackupTarget
from app.db.session import get_session
from app.services.events import bus
from app.utils.clock import utcnow
from app.utils.ids import new_id, slugify

TRASH_RETENTION_DAYS = 30


class ProjectManager:
    """Stateless. Holds no resources. Instantiated on demand by API routers."""

    async def list_projects(self, include_archived: bool = False, include_deleted: bool = False) -> list[ProjectOut]:
        async with get_session() as s:
            stmt = select(Project)
            if not include_deleted:
                stmt = stmt.where(Project.deleted_at.is_(None))
            if not include_archived:
                stmt = stmt.where(Project.status != "archived")
            rows = (await s.execute(stmt.order_by(Project.created_at.desc()))).scalars().all()
            return [ProjectOut.model_validate(r, from_attributes=True) for r in rows]

    async def get(self, project_id: str) -> ProjectOut | None:
        async with get_session() as s:
            row = await s.get(Project, project_id)
            return ProjectOut.model_validate(row, from_attributes=True) if row else None

    async def create(self, payload: ProjectCreate) -> ProjectOut:
        async with get_session() as s:
            await self._require_client(s, payload.client_id)
            slug = await self._unique_slug(s, slugify(payload.name))
            row = Project(
                id=new_id("prj_"),
                name=payload.name,
                slug=slug,
                client_id=payload.client_id,
                color_hex=payload.color_hex,
                description=payload.description,
                start_date=payload.start_date,
                compression_policy_id=payload.compression_policy_id,
            )
            s.add(row)
            try:
                await s.commit()
            except IntegrityError as exc:
                await s.rollback()
                raise SlugCollisionError("un projet porte déjà ce nom") from exc
            await s.refresh(row)
            await bus.publish("project.created", {"id": row.id, "name": row.name})
            return ProjectOut.model_validate(row, from_attributes=True)

    async def update(self, project_id: str, payload: ProjectUpdate) -> ProjectOut | None:
        async with get_session() as s:
            row = await s.get(Project, project_id)
            if row is None:
                return None
            changes = payload.model_dump(exclude_unset=True)
            await self._require_client(s, changes.get("client_id"))
            for field, value in changes.items():
                if value is None and field in ("name", "status"):
                    continue  # mandatory columns cannot be cleared
                setattr(row, field, value)
            if changes.get("status"):
                row.deleted_at = None
            await s.commit()
            await s.refresh(row)
            await bus.publish("project.updated", {"id": row.id})
            return ProjectOut.model_validate(row, from_attributes=True)

    async def soft_delete(self, project_id: str) -> bool:
        async with get_session() as s:
            row = await s.get(Project, project_id)
            if row is None:
                return False
            row.status = "deleted"
            row.deleted_at = utcnow()
            await s.commit()
            await bus.publish("project.deleted", {"id": project_id})
            return True

    async def restore(self, project_id: str) -> bool:
        async with get_session() as s:
            row = await s.get(Project, project_id)
            if row is None:
                return False
            row.status = "active"
            row.deleted_at = None
            await s.commit()
            await bus.publish("project.restored", {"id": project_id})
            return True

    async def purge_expired_trash(self) -> int:
        """Hard-delete projects soft-deleted more than 30 days ago. Called at startup.

        Only empty ones: a project that still owns files keeps its row, because those files are on
        disk and dropping their tracking would lose both the dedup history and the way back to them.
        """
        cutoff = utcnow() - timedelta(days=TRASH_RETENTION_DAYS)
        async with get_session() as s:
            has_files = select(IngestedFile.id).where(IngestedFile.project_id == Project.id).exists()
            stmt = select(Project.id).where(
                Project.deleted_at.is_not(None), Project.deleted_at < cutoff, ~has_files
            )
            ids = (await s.execute(stmt)).scalars().all()
            if ids:
                await s.execute(delete(CardMapping).where(CardMapping.project_id.in_(ids)))
                await s.execute(delete(ProjectBackupTarget).where(ProjectBackupTarget.project_id.in_(ids)))
                await s.execute(delete(Project).where(Project.id.in_(ids)))
                await s.commit()
                logger.info("Purged {} empty projects from trash", len(ids))
            return len(ids)

    async def merge(self, source_id: str, target_id: str) -> dict[str, Any]:
        if source_id == target_id:
            raise ConflictError("un projet ne peut pas être fusionné avec lui-même")
        async with get_session() as s:
            src = await s.get(Project, source_id)
            dst = await s.get(Project, target_id)
            if src is None or dst is None or dst.deleted_at is not None:
                raise ProjectNotFoundError()
            await s.execute(update(IngestedFile).where(IngestedFile.project_id == source_id).values(project_id=target_id))
            await s.execute(update(CardMapping).where(CardMapping.project_id == source_id).values(project_id=target_id))
            src.status = "deleted"
            src.deleted_at = utcnow()
            await s.commit()
            logger.info("Merged project {} into {}", source_id, target_id)
            await bus.publish("project.merged", {"source": source_id, "target": target_id})
            return {"source": source_id, "target": target_id}

    async def duplicate(self, project_id: str) -> ProjectOut:
        async with get_session() as s:
            src = await s.get(Project, project_id)
            if src is None:
                raise ProjectNotFoundError()
            slug = await self._unique_slug(s, slugify(f"{src.name} copy"))
            clone = Project(
                id=new_id("prj_"),
                name=f"{src.name} (copie)",
                slug=slug,
                client_id=src.client_id,
                color_hex=src.color_hex,
                description=src.description,
                start_date=src.start_date,
                compression_policy_id=src.compression_policy_id,
            )
            s.add(clone)
            await s.commit()
            await s.refresh(clone)
            return ProjectOut.model_validate(clone, from_attributes=True)

    async def list_clients(self) -> list[ClientOut]:
        async with get_session() as s:
            rows = (await s.execute(select(Client).order_by(Client.name))).scalars().all()
            return [ClientOut.model_validate(r, from_attributes=True) for r in rows]

    async def create_client(self, payload: ClientCreate) -> ClientOut:
        async with get_session() as s:
            slug = await self._unique_client_slug(s, slugify(payload.name))
            row = Client(id=new_id("cli_"), name=payload.name, slug=slug)
            s.add(row)
            try:
                await s.commit()
            except IntegrityError as exc:
                await s.rollback()
                raise SlugCollisionError("un client porte déjà ce nom") from exc
            await s.refresh(row)
            return ClientOut.model_validate(row, from_attributes=True)

    async def list_mappings(self) -> list[CardMapping]:
        """Links to live projects only: a card must not look assigned to a project in the trash."""
        async with get_session() as s:
            stmt = select(CardMapping).join(Project).where(Project.deleted_at.is_(None))
            rows = (await s.execute(stmt)).scalars().all()
            return list(rows)

    async def upsert_mapping(self, payload: MappingCreate) -> CardMapping:
        async with get_session() as s:
            project = await s.get(Project, payload.project_id)
            if project is None or project.deleted_at is not None:
                raise ProjectNotFoundError()
            existing = await s.get(CardMapping, payload.volume_uuid)
            if existing is None:
                existing = CardMapping(
                    volume_uuid=payload.volume_uuid,
                    project_id=payload.project_id,
                    volume_name=payload.volume_name,
                    device_model=payload.device_model,
                    notes=payload.notes,
                )
                s.add(existing)
            else:
                existing.project_id = payload.project_id
                existing.notes = payload.notes
                existing.last_seen_at = utcnow()
            await s.commit()
            await s.refresh(existing)
            await bus.publish("mapping.upserted", {"uuid": existing.volume_uuid, "project_id": existing.project_id})
            return existing

    async def set_backup_target(
        self, project_id: str, volume_uuid: str, volume_label: str | None, subpath: str = "KontentManager"
    ) -> ProjectBackupTarget:
        async with get_session() as s:
            project = await s.get(Project, project_id)
            if project is None:
                raise ProjectNotFoundError()
            row = await s.get(ProjectBackupTarget, project_id)
            if row is None:
                row = ProjectBackupTarget(
                    project_id=project_id, volume_uuid=volume_uuid, volume_label=volume_label, subpath=subpath
                )
                s.add(row)
            else:
                row.volume_uuid = volume_uuid
                row.volume_label = volume_label
                row.subpath = subpath
            await s.commit()
            await s.refresh(row)
            await bus.publish("backup_target.set", {"project_id": project_id, "volume_uuid": volume_uuid})
            return row

    async def get_backup_target(self, project_id: str) -> ProjectBackupTarget | None:
        async with get_session() as s:
            return await s.get(ProjectBackupTarget, project_id)

    async def list_backup_targets(self) -> list[ProjectBackupTarget]:
        async with get_session() as s:
            return list((await s.execute(select(ProjectBackupTarget))).scalars().all())

    async def clear_backup_target(self, project_id: str) -> None:
        async with get_session() as s:
            row = await s.get(ProjectBackupTarget, project_id)
            if row is not None:
                await s.delete(row)
                await s.commit()

    async def delete_mapping(self, volume_uuid: str) -> None:
        async with get_session() as s:
            row = await s.get(CardMapping, volume_uuid)
            if row is None:
                return
            await s.delete(row)
            await s.commit()

    async def _require_client(self, s: AsyncSession, client_id: str | None) -> None:
        if client_id is not None and await s.get(Client, client_id) is None:
            raise ClientNotFoundError("client introuvable")

    async def _unique_slug(self, s: AsyncSession, base: str) -> str:
        slug = base
        i = 2
        while True:
            exists = (await s.execute(select(Project).where(Project.slug == slug))).scalar_one_or_none()
            if exists is None:
                return slug
            slug = f"{base}-{i}"
            i += 1

    async def _unique_client_slug(self, s: AsyncSession, base: str) -> str:
        slug = base
        i = 2
        while True:
            exists = (await s.execute(select(Client).where(Client.slug == slug))).scalar_one_or_none()
            if exists is None:
                return slug
            slug = f"{base}-{i}"
            i += 1
