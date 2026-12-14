"""Bot speed pacing and SET_BOT_SPEED websocket handling."""

from __future__ import annotations

import pytest

from backend.ws.pacing import (
    BOT_SPEED_PRESETS,
    DEFAULT_BOT_DELAY,
    bot_delay_from_payload,
    clamp_bot_delay,
)
from tests.backend.test_rooms_ws import create


def test_clamp_bot_delay():
    assert clamp_bot_delay(-1) == 0.0
    assert clamp_bot_delay(99) == 5.0
    assert clamp_bot_delay(0.25) == 0.25


def test_bot_delay_from_preset_and_payload():
    assert bot_delay_from_payload({"preset": "instant"}) == BOT_SPEED_PRESETS["instant"]
    assert bot_delay_from_payload({"preset": "FAST"}) == BOT_SPEED_PRESETS["fast"]
    assert bot_delay_from_payload({"bot_delay": 1.0}) == 1.0
    with pytest.raises(ValueError, match="unknown"):
        bot_delay_from_payload({"preset": "ludicrous"})
    with pytest.raises(ValueError):
        bot_delay_from_payload({})


def _recv_until(ws, kind: str, limit: int = 20):
    for _ in range(limit):
        msg = ws.receive_json()
        if msg["type"] == kind:
            return msg
    raise AssertionError(f"no {kind} within {limit} messages")


def test_set_bot_speed_broadcast_and_clamps(client):
    room = create(client, [None, 1, 1, 1], bot_delay=DEFAULT_BOT_DELAY, time_limit=30)
    j = client.post(f"/api/v1/rooms/{room['room_id']}/join", json={"name": "me"}).json()
    with client.websocket_connect(f"/ws/game/{room['room_id']}?token={j['ws_token']}") as ws:
        joined = ws.receive_json()
        assert joined["type"] == "JOINED"
        assert joined["payload"]["room"]["config"]["bot_delay"] == DEFAULT_BOT_DELAY
        assert joined["payload"]["room"]["config"]["time_limit"] == 30

        ws.send_json({"type": "SET_BOT_SPEED", "payload": {"bot_delay": 12.0}})
        msg = _recv_until(ws, "BOT_SPEED")
        assert msg["payload"]["bot_delay"] == 5.0

        ws.send_json({"type": "SET_BOT_SPEED", "payload": {"preset": "instant"}})
        assert _recv_until(ws, "BOT_SPEED")["payload"]["bot_delay"] == 0.0

        ws.send_json({"type": "SET_BOT_SPEED", "payload": {"bot_delay": -3}})
        assert _recv_until(ws, "BOT_SPEED")["payload"]["bot_delay"] == 0.0

        r = client.get(f"/api/v1/rooms/{room['code']}")
        assert r.status_code == 200
        assert r.json()["config"]["bot_delay"] == 0.0
        assert r.json()["config"]["time_limit"] == 30
