"""`VaultPath`: the only place where a path from outside the process becomes trusted.

Rules (PROJECT_SPECIFICATION.md §6.2, ARCHITECTURE.md §8.1):

- vault-relative, `/`-separated, Unicode NFC; duplicate and trailing slashes collapse;
- no absolute paths, drive letters, `.` or `..` segments, NUL or control characters,
  backslashes, or the characters `\\ / : * ? " < > | # ^ [ ]`;
- no segment with a leading `.` (hidden), a trailing space or dot, or a Windows reserved
  name (`CON`, `PRN`, `AUX`, `NUL`, `COM1` to `COM9`, `LPT1` to `LPT9`, with or without
  an extension);
- segments at most 255 UTF-8 bytes, paths at most 240 characters;
- `key` is the casefolded NFC form, used for case-insensitive uniqueness.

Hidden system folders (`.trash`, `.promptos`) are never accepted from user input. Internal
operations build those paths with `VaultPath.system()`.
"""

from __future__ import annotations

import posixpath
import re
import unicodedata
from dataclasses import dataclass

from app.vault.exceptions import InvalidPathError

FORBIDDEN_CHARACTERS = frozenset('\\/:*?"<>|#^[]')
RESERVED_NAMES = frozenset(
    {"CON", "PRN", "AUX", "NUL"}
    | {f"COM{index}" for index in range(1, 10)}
    | {f"LPT{index}" for index in range(1, 10)}
)
TRASH_FOLDER = ".trash"
PROMPTOS_FOLDER = ".promptos"
SYSTEM_FOLDERS = frozenset({TRASH_FOLDER, PROMPTOS_FOLDER})
MAX_SEGMENT_BYTES = 255
MAX_PATH_CHARS = 240
MAX_SYSTEM_PATH_CHARS = 1024
MARKDOWN_SUFFIX = ".md"

_DRIVE = re.compile(r"^[A-Za-z]:")
# Bidirectional overrides and isolates can disguise a file name's extension.
_BIDI_CONTROLS = frozenset("‪‫‬‭‮⁦⁧⁨⁩")


def path_key(value: str) -> str:
    """Case-insensitive comparison key: NFC, casefolded, NFC again."""
    return unicodedata.normalize("NFC", unicodedata.normalize("NFC", value).casefold())


def _segment_problem(segment: str) -> str | None:
    if segment in {".", ".."}:
        return "Path traversal ('.' or '..') is not allowed"
    if segment.startswith("."):
        return "Names may not start with '.'"
    bad = sorted({char for char in segment if char in FORBIDDEN_CHARACTERS})
    if bad:
        shown = " ".join(f"'{char}'" for char in bad)
        return f"Names may not contain {shown}"
    if segment.endswith((" ", ".")):
        return "Names may not end with a space or a dot"
    if segment.split(".", 1)[0].rstrip(" ").upper() in RESERVED_NAMES:
        return "Names may not be a reserved Windows device name (CON, NUL, COM1…)"
    if len(segment.encode("utf-8")) > MAX_SEGMENT_BYTES:
        return f"Names may be at most {MAX_SEGMENT_BYTES} bytes long"
    return None


def _check_characters(raw: str) -> None:
    for char in raw:
        code = ord(char)
        if code == 0:
            raise InvalidPathError("Paths may not contain NUL characters")
        if code < 0x20 or 0x7F <= code <= 0x9F:
            raise InvalidPathError("Paths may not contain control characters")
        if char in _BIDI_CONTROLS:
            raise InvalidPathError("Paths may not contain bidirectional control characters")


def validate_name(name: str) -> str:
    """A single path segment (file or folder name), NFC-normalized."""
    if not isinstance(name, str) or not name:
        raise InvalidPathError("Name is empty")
    _check_characters(name)
    normalized = unicodedata.normalize("NFC", name)
    if "/" in normalized:
        raise InvalidPathError("Names may not contain '/'")
    problem = _segment_problem(normalized)
    if problem:
        raise InvalidPathError(problem)
    return normalized


@dataclass(frozen=True, slots=True)
class VaultPath:
    """A validated vault-relative path. `''` is the vault root."""

    value: str
    key: str

    # --- construction ----------------------------------------------------------------

    @classmethod
    def parse(cls, raw: object, *, allow_root: bool = False) -> VaultPath:
        """Validate user input. Raises `InvalidPathError` (422 invalid_path)."""
        return cls._parse(raw, allow_root=allow_root, allow_system=False)

    @classmethod
    def system(cls, folder: str, rest: VaultPath | str = "") -> VaultPath:
        """A path inside a hidden system folder, for internal operations only."""
        if folder not in SYSTEM_FOLDERS:
            raise ValueError(f"{folder!r} is not a system folder")
        tail = rest.value if isinstance(rest, VaultPath) else rest
        raw = f"{folder}/{tail}" if tail else folder
        return cls._parse(raw, allow_root=False, allow_system=True)

    @classmethod
    def from_disk(cls, raw: str) -> VaultPath:
        """A path found while walking the vault (may be inside a system folder)."""
        return cls._parse(raw, allow_root=False, allow_system=True)

    @classmethod
    def root(cls) -> VaultPath:
        return cls("", "")

    @classmethod
    def _parse(cls, raw: object, *, allow_root: bool, allow_system: bool) -> VaultPath:
        if not isinstance(raw, str):
            raise InvalidPathError("Path must be a string")
        _check_characters(raw)
        text = unicodedata.normalize("NFC", raw)
        if text.startswith(("/", "\\")):
            raise InvalidPathError("Path must be relative to the vault, not absolute")
        if _DRIVE.match(text):
            raise InvalidPathError("Windows drive paths are not allowed")
        if "\\" in text:
            raise InvalidPathError("Use '/' to separate folders; '\\' is not allowed")
        segments = [segment for segment in text.split("/") if segment != ""]
        if not segments:
            if allow_root:
                return cls.root()
            raise InvalidPathError("Path is empty")
        for index, segment in enumerate(segments):
            if allow_system and index == 0 and segment in SYSTEM_FOLDERS:
                continue
            problem = _segment_problem(segment)
            if problem:
                raise InvalidPathError(problem)
        value = "/".join(segments)
        is_system = segments[0] in SYSTEM_FOLDERS
        limit = MAX_SYSTEM_PATH_CHARS if is_system else MAX_PATH_CHARS
        if len(value) > limit:
            raise InvalidPathError(f"Paths may be at most {limit} characters long")
        return cls(value, path_key(value))

    # --- properties --------------------------------------------------------------------

    @property
    def is_root(self) -> bool:
        return self.value == ""

    @property
    def parts(self) -> tuple[str, ...]:
        return tuple(self.value.split("/")) if self.value else ()

    @property
    def name(self) -> str:
        return self.parts[-1] if self.value else ""

    @property
    def suffix(self) -> str:
        """Lowercased extension including the dot, or ''."""
        name = self.name
        dot = name.rfind(".")
        return name[dot:].lower() if dot > 0 else ""

    @property
    def stem(self) -> str:
        name = self.name
        dot = name.rfind(".")
        return name[:dot] if dot > 0 else name

    @property
    def is_markdown(self) -> bool:
        return self.suffix == MARKDOWN_SUFFIX

    @property
    def is_system(self) -> bool:
        return bool(self.value) and self.parts[0] in SYSTEM_FOLDERS

    @property
    def parent(self) -> VaultPath:
        if not self.value:
            return self
        head = posixpath.dirname(self.value)
        return VaultPath(head, path_key(head)) if head else VaultPath.root()

    # --- derivation ----------------------------------------------------------------------

    def child(self, name: str) -> VaultPath:
        segment = validate_name(name)
        value = f"{self.value}/{segment}" if self.value else segment
        limit = MAX_SYSTEM_PATH_CHARS if self.is_system else MAX_PATH_CHARS
        if len(value) > limit:
            raise InvalidPathError(f"Paths may be at most {limit} characters long")
        return VaultPath(value, path_key(value))

    def with_name(self, name: str) -> VaultPath:
        return self.parent.child(name)

    def is_within(self, folder: VaultPath) -> bool:
        """True when this path is `folder` itself or inside it (case-insensitive)."""
        if folder.is_root:
            return True
        return self.key == folder.key or self.key.startswith(folder.key + "/")

    def relative_to(self, folder: VaultPath) -> str:
        if folder.is_root:
            return self.value
        if not self.is_within(folder) or self.key == folder.key:
            raise ValueError(f"{self.value!r} is not inside {folder.value!r}")
        return self.value[len(folder.value) + 1 :]

    def rebase(self, old_folder: VaultPath, new_folder: VaultPath) -> VaultPath:
        """This path moved from inside `old_folder` to the same place in `new_folder`."""
        rest = self.relative_to(old_folder)
        value = f"{new_folder.value}/{rest}" if new_folder.value else rest
        return VaultPath._parse(value, allow_root=False, allow_system=new_folder.is_system)

    def __str__(self) -> str:
        return self.value
