"""Pluggable job runners. Register new kinds with `register_runner`."""

from __future__ import annotations

from typing import Callable, Dict

from .base import JobRunner

_REGISTRY: Dict[str, Callable[[], JobRunner]] = {}


def register_runner(kind: str, factory: Callable[[], JobRunner]) -> None:
    _REGISTRY[kind] = factory


def make_runner(kind: str) -> JobRunner:
    if kind not in _REGISTRY:
        raise KeyError(f"no runner for {kind}")
    return _REGISTRY[kind]()


def known_kinds():
    return sorted(_REGISTRY)


def _defaults() -> None:
    from .morph import MorphKeyframeRunner, MorphStreamRunner
    from .preview import ForgePreviewRunner
    from .voice import VoiceEnrollRunner, VoiceStreamRunner

    register_runner("forge.preview", ForgePreviewRunner)
    register_runner("morph.keyframe", MorphKeyframeRunner)
    register_runner("morph.stream", MorphStreamRunner)
    register_runner("voice.enroll", VoiceEnrollRunner)
    register_runner("voice.stream", VoiceStreamRunner)


_defaults()
