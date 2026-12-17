"""Architecture guards (CLAUDE.md non-negotiable rules 2 and 3).

Only the vault subsystem (`app/vault`) touches files directly. Everything else goes
through VaultService → VaultStorage. The backup service is the one documented exception:
it writes archives to BACKUP_DIR, never to the vault, and reads the vault through
VaultStorage.add_to_tar.
"""

from __future__ import annotations

import ast
from pathlib import Path

APP = Path(__file__).resolve().parents[2] / "app"
ALLOWED = {
    APP / "vault",  # the single write path
}
ALLOWED_FILES = {
    APP / "services" / "backup_service.py",  # BACKUP_DIR only
    APP / "services" / "health_service.py",  # read-only checks (exists, os.access)
}
FORBIDDEN_CALLS = {
    "open",
    "write_text",
    "write_bytes",
    "unlink",
    "rename",
    "replace",
    "rmdir",
    "mkdir",
    "touch",
    "symlink_to",
    "chmod",
    "remove",
    "removedirs",
    "makedirs",
    "rmtree",
    "copyfile",
    "copy",
    "copy2",
    "copytree",
    "move",
}
FORBIDDEN_MODULES = {"shutil"}


def _python_files() -> list[Path]:
    files = []
    for path in APP.rglob("*.py"):
        if any(path.is_relative_to(folder) for folder in ALLOWED) or path in ALLOWED_FILES:
            continue
        files.append(path)
    return files


def _call_name(node: ast.Call) -> tuple[str | None, str | None]:
    func = node.func
    if isinstance(func, ast.Name):
        return None, func.id
    if isinstance(func, ast.Attribute):
        owner = func.value
        owner_name = owner.id if isinstance(owner, ast.Name) else None
        return owner_name, func.attr
    return None, None


def test_only_the_vault_subsystem_touches_files() -> None:
    offenders: list[str] = []
    for path in _python_files():
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import | ast.ImportFrom):
                names = [alias.name for alias in node.names]
                module = node.module if isinstance(node, ast.ImportFrom) else None
                if module in FORBIDDEN_MODULES or FORBIDDEN_MODULES & set(names):
                    offenders.append(f"{path.relative_to(APP)}:{node.lineno} imports shutil")
            if not isinstance(node, ast.Call):
                continue
            owner, name = _call_name(node)
            if name is None:
                continue
            if name == "open" and owner in {None, "os", "io", "Path", "builtins"}:
                offenders.append(f"{path.relative_to(APP)}:{node.lineno} calls open()")
            elif name in FORBIDDEN_CALLS - {"open", "replace", "copy", "move", "remove"}:
                offenders.append(f"{path.relative_to(APP)}:{node.lineno} calls .{name}()")
            elif name in {"remove", "replace", "rename"} and owner == "os":
                offenders.append(f"{path.relative_to(APP)}:{node.lineno} calls os.{name}()")
    assert offenders == []


def test_routers_do_not_import_repositories_or_the_vault_subsystem() -> None:
    offenders = []
    for path in (APP / "api").rglob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.module:
                if node.module.startswith("app.repositories") and node.module != (
                    "app.repositories.index_repository"
                ):
                    offenders.append(f"{path.name}: {node.module}")
                if node.module == "app.vault.storage":
                    offenders.append(f"{path.name}: {node.module}")
    assert offenders == []


def test_subsystems_do_not_import_routers_or_services() -> None:
    offenders = []
    for subsystem in ("vault", "markdown", "jobs"):
        for path in (APP / subsystem).rglob("*.py"):
            tree = ast.parse(path.read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                if (
                    isinstance(node, ast.ImportFrom)
                    and node.module
                    and node.module.startswith(("app.api", "app.services"))
                ):
                    offenders.append(f"{subsystem}/{path.name}: {node.module}")
    assert offenders == []
