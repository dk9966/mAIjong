"""Bot action pacing: delays between automated discards and claims."""

from __future__ import annotations

DEFAULT_BOT_DELAY = 0.6
MIN_BOT_DELAY = 0.0
MAX_BOT_DELAY = 5.0

BOT_SPEED_PRESETS: dict[str, float] = {
    "slow": 1.2,
    "normal": DEFAULT_BOT_DELAY,
    "fast": 0.25,
    "instant": 0.0,
}


def clamp_bot_delay(seconds: float) -> float:
    return max(MIN_BOT_DELAY, min(MAX_BOT_DELAY, float(seconds)))


def bot_delay_from_payload(payload: dict[str, object]) -> float:
    """Resolve a client SET_BOT_SPEED payload to a clamped delay in seconds."""
    preset = payload.get("preset")
    if preset is not None:
        key = str(preset).lower()
        if key not in BOT_SPEED_PRESETS:
            raise ValueError(f"unknown bot speed preset {preset!r}")
        return BOT_SPEED_PRESETS[key]
    if "bot_delay" not in payload:
        raise ValueError("expected bot_delay or preset")
    raw = payload["bot_delay"]
    try:
        seconds = float(raw)  # type: ignore[arg-type]
    except (TypeError, ValueError) as e:
        raise ValueError("bot_delay must be a number") from e
    return clamp_bot_delay(seconds)
