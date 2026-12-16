"""Export the FastAPI OpenAPI schema as JSON without starting a server.

Used by `npm run gen:api`. Settings are built from throwaway values and the local
.env is ignored, so the output is deterministic and no database connection is made.

    python scripts/export_openapi.py --output openapi.json
"""

from __future__ import annotations

import argparse
import base64
import json
import secrets
import sys
from pathlib import Path

API_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(API_DIR))

from pydantic import SecretStr  # noqa: E402

from app.core.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402


def build_schema() -> dict[str, object]:
    settings = Settings(
        _env_file=None,
        environment="development",
        log_level="WARNING",
        database_url=SecretStr("postgresql+asyncpg://openapi:export@127.0.0.1:1/openapi"),
        promptos_secret_key=SecretStr(secrets.token_urlsafe(48)),
        promptos_encryption_key=SecretStr(
            base64.urlsafe_b64encode(secrets.token_bytes(32)).decode()
        ),
    )
    return create_app(settings).openapi()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Write to this file instead of stdout")
    args = parser.parse_args()
    payload = json.dumps(build_schema(), indent=2, ensure_ascii=False) + "\n"
    if args.output:
        args.output.write_text(payload, encoding="utf-8")
    else:
        sys.stdout.write(payload)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
