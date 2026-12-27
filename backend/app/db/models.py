"""SQLAlchemy 2.0 models mirroring the schema defined in the product prompt.

Stored in SQLite WAL. IDs are ULIDs stored as TEXT (generated app-side).
"""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import Column, DateTime, Float, ForeignKey, Index, Integer, String, Table, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from app.utils.clock import utcnow


class Base(DeclarativeBase):
    pass


class Client(Base):
    __tablename__ = "clients"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    slug: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    projects: Mapped[list[Project]] = relationship(back_populates="client")


class CompressionPolicy(Base):
    __tablename__ = "compression_policies"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    video_enabled: Mapped[int] = mapped_column(Integer, default=0)
    video_preset: Mapped[str | None] = mapped_column(String, nullable=True)
    video_delay_days: Mapped[int] = mapped_column(Integer, default=7)
    raw_burst_enabled: Mapped[int] = mapped_column(Integer, default=0)
    audio_enabled: Mapped[int] = mapped_column(Integer, default=0)
    audio_preset: Mapped[str | None] = mapped_column(String, nullable=True)
    is_default: Mapped[int] = mapped_column(Integer, default=0)


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    slug: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    client_id: Mapped[str | None] = mapped_column(ForeignKey("clients.id"))
    status: Mapped[str] = mapped_column(String, default="active")
    color_hex: Mapped[str | None] = mapped_column(String, nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    start_date: Mapped[date | None] = mapped_column(DateTime, nullable=True)
    compression_policy_id: Mapped[str | None] = mapped_column(ForeignKey("compression_policies.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    client: Mapped[Client | None] = relationship(back_populates="projects")
    files: Mapped[list[IngestedFile]] = relationship(back_populates="project")
    mappings: Mapped[list[CardMapping]] = relationship(back_populates="project")


class CardMapping(Base):
    __tablename__ = "card_mappings"
    volume_uuid: Mapped[str] = mapped_column(String, primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), nullable=False)
    volume_name: Mapped[str | None] = mapped_column(String, nullable=True)
    device_model: Mapped[str | None] = mapped_column(String, nullable=True)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    project: Mapped[Project] = relationship(back_populates="mappings")


class ProjectBackupTarget(Base):
    """The external drive a project is backed up to, recognised by volume_uuid when plugged in.

    One backup drive per project. When that drive is connected, the import flow auto-selects it as
    the destination, so a project's rushes always land on the right disk.
    """

    __tablename__ = "project_backup_targets"
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), primary_key=True)
    volume_uuid: Mapped[str] = mapped_column(String, nullable=False, index=True)
    volume_label: Mapped[str | None] = mapped_column(String, nullable=True)
    subpath: Mapped[str] = mapped_column(String, default="KontentManager")
    registered_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ScanSession(Base):
    __tablename__ = "scan_sessions"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    volume_uuid: Mapped[str] = mapped_column(String, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    total_files: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str | None] = mapped_column(String, nullable=True)


class IngestedFile(Base):
    __tablename__ = "ingested_files"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    content_hash: Mapped[str] = mapped_column(String, nullable=False, index=True)
    partial_hash: Mapped[str] = mapped_column(String, nullable=False, index=True)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    original_name: Mapped[str] = mapped_column(String, nullable=False)
    dest_path: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), nullable=False, index=True)
    source_volume_uuid: Mapped[str | None] = mapped_column(String, nullable=True)
    file_category: Mapped[str | None] = mapped_column(String, nullable=True)
    mime_type: Mapped[str | None] = mapped_column(String, nullable=True)
    codec: Mapped[str | None] = mapped_column(String, nullable=True)
    camera_make: Mapped[str | None] = mapped_column(String, nullable=True)
    camera_model: Mapped[str | None] = mapped_column(String, nullable=True)
    capture_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    capture_tz_offset: Mapped[int | None] = mapped_column(Integer, nullable=True)
    duration_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bitrate: Mapped[int | None] = mapped_column(Integer, nullable=True)
    gps_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    gps_lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    exif_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_compressed: Mapped[int] = mapped_column(Integer, default=0)
    compressed_from_id: Mapped[str | None] = mapped_column(ForeignKey("ingested_files.id"), nullable=True)
    protected: Mapped[int] = mapped_column(Integer, default=0)
    ingested_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    project: Mapped[Project] = relationship(back_populates="files")


class FileCopy(Base):
    """A second, verified copy of a library file on another disk."""

    __tablename__ = "file_copies"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    file_id: Mapped[str] = mapped_column(
        ForeignKey("ingested_files.id", ondelete="CASCADE"), nullable=False, index=True
    )
    path: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    # Cleared when an integrity check finds the copy missing or damaged; the next run redoes it.
    healthy: Mapped[int] = mapped_column(Integer, default=1)
    verified_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class IntegrityCheck(Base):
    """Outcome of a completed check. project_id is null for the whole library, and deliberately not a
    foreign key: this history must never block the purge of a project."""

    __tablename__ = "integrity_checks"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    project_id: Mapped[str | None] = mapped_column(String, nullable=True, index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    ended_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    ok: Mapped[int] = mapped_column(Integer, default=0)
    problems: Mapped[int] = mapped_column(Integer, default=0)
    offline: Mapped[int] = mapped_column(Integer, default=0)


Index("idx_files_partial_hash", IngestedFile.partial_hash)
Index("idx_files_content_hash", IngestedFile.content_hash)
Index("idx_files_project", IngestedFile.project_id)

# Dedup invariant enforced by the DB, not just app code: the same content (the FULL content_hash,
# never the partial hash -- two distinct files can share a 1 MB header + size) cannot be ingested
# twice, closing the check-then-insert race between two concurrent imports. Sidecars are exempt:
# they carry no media of their own and must travel with every clip they accompany, so two
# byte-identical sidecars (e.g. the same camera XML emitted per clip) are allowed.
Index(
    "uq_files_content",
    IngestedFile.content_hash,
    unique=True,
    sqlite_where=IngestedFile.file_category != "sidecar",
)


class Tag(Base):
    __tablename__ = "tags"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    color_hex: Mapped[str | None] = mapped_column(String, nullable=True)


file_tags = Table(
    "file_tags",
    Base.metadata,
    Column("file_id", String, ForeignKey("ingested_files.id"), primary_key=True),
    Column("tag_id", String, ForeignKey("tags.id"), primary_key=True),
)


class CompressionJob(Base):
    __tablename__ = "compression_jobs"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    source_file_id: Mapped[str] = mapped_column(ForeignKey("ingested_files.id"))
    job_type: Mapped[str | None] = mapped_column(String, nullable=True)
    preset: Mapped[str | None] = mapped_column(String, nullable=True)
    status: Mapped[str] = mapped_column(String, default="queued")
    priority: Mapped[int] = mapped_column(Integer, default=5)
    size_before: Mapped[int | None] = mapped_column(Integer, nullable=True)
    size_after: Mapped[int | None] = mapped_column(Integer, nullable=True)
    duration_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    output_file_id: Mapped[str | None] = mapped_column(ForeignKey("ingested_files.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class IngestLog(Base):
    __tablename__ = "ingest_logs"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    session_id: Mapped[str | None] = mapped_column(ForeignKey("scan_sessions.id"), nullable=True)
    file_id: Mapped[str | None] = mapped_column(String, nullable=True)
    level: Mapped[str | None] = mapped_column(String, nullable=True)
    message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class UsagePattern(Base):
    __tablename__ = "usage_patterns"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    pattern_type: Mapped[str | None] = mapped_column(String, nullable=True)
    payload_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    observed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
