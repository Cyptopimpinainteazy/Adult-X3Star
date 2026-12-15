"""forge.preview: one higher-res keyframe of a saved form for the creator's Forge UI."""

from __future__ import annotations

from typing import List

from ..context import JobContext
from ..receipt import Output, file_output
from .base import JobRunner
from .morph import form_from, generate_keyframe


class ForgePreviewRunner(JobRunner):
    kind = "forge.preview"

    def run(self, ctx: JobContext) -> List[Output]:
        ctx.state = "preview"
        form = form_from(ctx.inputs)
        form["workflow"] = "x3star-forge-preview@1"
        out = generate_keyframe(ctx, form, "preview.png", preview=True)
        # TODO: upload the preview to Forge's private store via a presigned PUT; Forge shows it to the owner only.
        ctx.progress = 100
        return [file_output(out)]
