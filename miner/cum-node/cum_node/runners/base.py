"""Runner interface."""

from __future__ import annotations

import abc
from typing import List

from ..context import JobContext
from ..receipt import Output


class JobRunner(abc.ABC):
    kind: str = "base"
    version: str = "0.1.0"

    @abc.abstractmethod
    def run(self, ctx: JobContext) -> List[Output]:
        """Do the work. Check ctx.check() often; write outputs under ctx.tmp.out; return them."""

    def on_control(self, ctx: JobContext, msg: dict) -> bool:
        """Handle a control message from Forge (switch_form, say, tip, end). Return True if handled."""
        return False

    def cancel(self, ctx: JobContext) -> None:
        """Abort external work immediately (ComfyUI interrupt, close streams). Called from the heartbeat thread."""
