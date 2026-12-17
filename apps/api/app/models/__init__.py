"""ORM models. Importing this package registers every table on `Base.metadata`
(used by Alembic and the schema drift test)."""

from app.models.activity import ActivityEvent, PromptExecution
from app.models.base import Base
from app.models.history import ChangeLog, ConsumerOffset, Revision, SyncConflict, TrashEntry
from app.models.identity import (
    ApiToken,
    AuditLog,
    User,
    UserSession,
    UserSettings,
    Vault,
    VaultMember,
)
from app.models.jobs import Job, WorkerHeartbeat
from app.models.vault_index import (
    Attachment,
    Folder,
    Link,
    Note,
    NoteAlias,
    NoteChunk,
    NoteTag,
    Tag,
)

__all__ = [
    "ActivityEvent",
    "ApiToken",
    "Attachment",
    "AuditLog",
    "Base",
    "ChangeLog",
    "ConsumerOffset",
    "Folder",
    "Job",
    "Link",
    "Note",
    "NoteAlias",
    "NoteChunk",
    "NoteTag",
    "PromptExecution",
    "Revision",
    "SyncConflict",
    "Tag",
    "TrashEntry",
    "User",
    "UserSession",
    "UserSettings",
    "Vault",
    "VaultMember",
    "WorkerHeartbeat",
]
