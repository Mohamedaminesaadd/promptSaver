"""Note templates (spec §6.10): Obsidian core Templates placeholders.

`{{title}}`, `{{date}}`, `{{time}}`, `{{date:FORMAT}}` and `{{time:FORMAT}}` with moment.js
tokens (YYYY, YY, MM, M, DD, D, HH, H, mm, ss). Any other `{{…}}` is left untouched, so
prompt variables survive.
"""

from __future__ import annotations

import re
from datetime import datetime

_PLACEHOLDER = re.compile(r"{{\s*(title|date|time)(?::([^}]*))?\s*}}")
_TOKENS = re.compile(r"YYYY|YY|MM|M|DD|D|HH|H|mm|ss")
DEFAULT_DATE_FORMAT = "YYYY-MM-DD"
DEFAULT_TIME_FORMAT = "HH:mm"


def format_moment(moment: datetime, pattern: str) -> str:
    def replace(match: re.Match[str]) -> str:
        token = match.group(0)
        return {
            "YYYY": f"{moment.year:04d}",
            "YY": f"{moment.year % 100:02d}",
            "MM": f"{moment.month:02d}",
            "M": str(moment.month),
            "DD": f"{moment.day:02d}",
            "D": str(moment.day),
            "HH": f"{moment.hour:02d}",
            "H": str(moment.hour),
            "mm": f"{moment.minute:02d}",
            "ss": f"{moment.second:02d}",
        }[token]

    return _TOKENS.sub(replace, pattern)


def render_template(text: str, *, title: str, now: datetime) -> str:
    def replace(match: re.Match[str]) -> str:
        name, pattern = match.group(1), match.group(2)
        if name == "title":
            return title
        default = DEFAULT_DATE_FORMAT if name == "date" else DEFAULT_TIME_FORMAT
        return format_moment(now, pattern.strip() if pattern else default)

    return _PLACEHOLDER.sub(replace, text)
