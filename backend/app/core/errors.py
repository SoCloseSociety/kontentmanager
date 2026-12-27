"""Typed errors. Handlers in server.py turn these into {data: null, error: {...}}."""

from __future__ import annotations


class KMError(Exception):
    code: str = "INTERNAL_ERROR"
    status: int = 500

    def __init__(self, message: str = "", details: object | None = None) -> None:
        self.message = message or self.__class__.__doc__ or self.code
        self.details = details
        super().__init__(self.message)


class NotFoundError(KMError):
    code = "NOT_FOUND"
    status = 404


class ProjectNotFoundError(NotFoundError):
    code = "PROJECT_NOT_FOUND"


class ClientNotFoundError(NotFoundError):
    code = "CLIENT_NOT_FOUND"


class CardMappingNotFoundError(NotFoundError):
    code = "CARD_MAPPING_NOT_FOUND"


class FileNotFoundInDBError(NotFoundError):
    code = "FILE_NOT_FOUND"


class ConflictError(KMError):
    code = "CONFLICT"
    status = 409


class SlugCollisionError(ConflictError):
    code = "SLUG_COLLISION"


class ImportInProgressError(ConflictError):
    code = "IMPORT_IN_PROGRESS"


class DestinationUnavailableError(ConflictError):
    code = "DESTINATION_UNAVAILABLE"


class ValidationFailedError(KMError):
    code = "VALIDATION_FAILED"
    status = 422


class CopyVerificationError(KMError):
    code = "COPY_HASH_MISMATCH"


class DiskFullError(KMError):
    code = "DISK_FULL"
    status = 507


class AnotherInstanceRunningError(KMError):
    code = "ANOTHER_INSTANCE_RUNNING"
    status = 409
