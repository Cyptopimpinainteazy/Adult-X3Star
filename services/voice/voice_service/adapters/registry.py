"""Engine registry. XTTS-v2 is the primary engine; Fish Speech the alternative."""

from __future__ import annotations

from typing import Callable, Dict

from .base import VoiceAdapter

_FACTORIES: Dict[str, Callable[[], VoiceAdapter]] = {}
_INSTANCES: Dict[str, VoiceAdapter] = {}


def register_adapter(name: str, factory: Callable[[], VoiceAdapter]) -> None:
    _FACTORIES[name] = factory
    _INSTANCES.pop(name, None)


def get_adapter(name: str, *, model_dir: str = "./models", device: str = "cuda") -> VoiceAdapter:
    if name not in _FACTORIES:
        raise KeyError(f"unknown voice engine: {name}")
    if name not in _INSTANCES:
        inst = _FACTORIES[name]()
        inst.load(model_dir, device)  # raises NotImplementedError until weights are wired
        _INSTANCES[name] = inst
    return _INSTANCES[name]


def _defaults() -> None:
    from .dev_tone import DevToneAdapter
    from .fish_speech import FishSpeechAdapter
    from .xtts import XTTSv2Adapter

    register_adapter("xtts_v2", XTTSv2Adapter)
    register_adapter("fish_speech", FishSpeechAdapter)
    register_adapter("dev_tone", DevToneAdapter)


_defaults()
