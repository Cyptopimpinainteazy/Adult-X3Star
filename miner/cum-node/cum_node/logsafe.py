"""Logging that never prints media: a filter that redacts base64 blobs, media keys and raw bytes."""

from __future__ import annotations

import logging
import re

_B64 = re.compile(r"[A-Za-z0-9+/=]{120,}")
_KEYS = re.compile(r"(devmem|s3|r2|t)://\S+")


class RedactFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        msg = record.getMessage()
        msg = _B64.sub("[redacted-b64]", msg)
        msg = _KEYS.sub("[redacted-key]", msg)
        record.msg, record.args = msg, None
        return True


def setup_logging(level: str = "INFO") -> logging.Logger:
    log = logging.getLogger("cum_node")
    if not log.handlers:
        h = logging.StreamHandler()
        h.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
        h.addFilter(RedactFilter())
        log.addHandler(h)
    log.setLevel(level)
    return log
