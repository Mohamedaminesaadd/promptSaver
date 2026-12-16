#!/usr/bin/env python3
"""Create the repository-root .env from .env.example with freshly generated secrets.

- Never overwrites an existing .env unless --force is given.
- Generates POSTGRES_PASSWORD, PROMPTOS_SECRET_KEY and PROMPTOS_ENCRYPTION_KEY.
- Moves local ports to the next free one when the default is already in use
  (disable with --no-auto-ports).
- Writes the file with mode 0600 and never prints secret values.

Standard library only:  python3 infrastructure/scripts/generate_env.py
"""

from __future__ import annotations

import argparse
import base64
import os
import secrets
import socket
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EXAMPLE = ROOT / ".env.example"
TARGET = ROOT / ".env"
PORT_KEYS = ("POSTGRES_PORT", "API_PORT", "WEB_DEV_PORT", "WEB_PORT")
MAX_PORT_PROBES = 50


def parse_env(lines: list[str]) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        values[key.strip()] = value.strip()
    return values


def port_is_free(port: int) -> bool:
    for host in ("127.0.0.1", "0.0.0.0"):  # noqa: S104 - probing, not serving
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            try:
                sock.bind((host, port))
            except OSError:
                return False
    return True


def pick_port(preferred: int, taken: set[int]) -> int:
    for candidate in range(preferred, preferred + MAX_PORT_PROBES):
        if candidate not in taken and port_is_free(candidate):
            return candidate
    raise SystemExit(f"No free port found in {preferred}-{preferred + MAX_PORT_PROBES - 1}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("--force", action="store_true", help="overwrite an existing .env")
    parser.add_argument("--no-auto-ports", action="store_true", help="keep the default ports")
    args = parser.parse_args()

    if TARGET.exists() and not args.force:
        print(f".env already exists at {TARGET}; leaving it untouched (use --force to regenerate).")
        return 0

    template_lines = EXAMPLE.read_text(encoding="utf-8").splitlines()
    values = parse_env(template_lines)

    generated: dict[str, str] = {
        "POSTGRES_PASSWORD": secrets.token_hex(24),  # URL-safe: embedded in DATABASE_URL
        "PROMPTOS_SECRET_KEY": secrets.token_urlsafe(48),
        "PROMPTOS_ENCRYPTION_KEY": base64.urlsafe_b64encode(secrets.token_bytes(32)).decode(),
        "PROMPTOS_UID": str(os.getuid()),
        "PROMPTOS_GID": str(os.getgid()),
    }

    port_changes: list[str] = []
    taken: set[int] = set()
    for key in PORT_KEYS:
        preferred = int(values[key])
        chosen = preferred if args.no_auto_ports else pick_port(preferred, taken)
        taken.add(chosen)
        generated[key] = str(chosen)
        if chosen != preferred:
            port_changes.append(f"  {key}: {preferred} is in use, using {chosen}")

    generated["DATABASE_URL"] = (
        f"postgresql+asyncpg://{values['POSTGRES_USER']}:{generated['POSTGRES_PASSWORD']}"
        f"@localhost:{generated['POSTGRES_PORT']}/{values['POSTGRES_DB']}"
    )
    generated["PUBLIC_BASE_URL"] = f"http://localhost:{generated['WEB_DEV_PORT']}"
    generated["DOCKER_PUBLIC_BASE_URL"] = f"http://localhost:{generated['WEB_PORT']}"

    output: list[str] = []
    for line in template_lines:
        key = line.split("=", 1)[0].strip() if "=" in line and not line.lstrip().startswith("#") else None
        if key in generated:
            output.append(f"{key}={generated[key]}")
        else:
            output.append(line)

    fd = os.open(TARGET, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        handle.write("\n".join(output) + "\n")
    os.chmod(TARGET, 0o600)

    print(f"Created {TARGET.relative_to(ROOT)} with generated secrets (mode 600).")
    if port_changes:
        print("Ports adjusted because the defaults are busy on this machine:")
        print("\n".join(port_changes))
    print(
        "Ports: PostgreSQL {POSTGRES_PORT} · API {API_PORT} · Vite {WEB_DEV_PORT} · "
        "Docker web {WEB_PORT}".format(**generated)
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
