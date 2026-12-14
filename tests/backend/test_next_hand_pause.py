"""Between-hand countdown: pause / resume (solo human vs three bots only)."""

from __future__ import annotations

import asyncio
import time

import pytest

from backend.ws.hub import Room, RoomConfig
from engine.match import new_match
from engine.score import ScoringRules
from tests.backend.test_rooms_ws import create


class FakeSocket:
    def __init__(self) -> None:
        self.out: list[dict] = []

    async def send_json(self, data: dict) -> None:
        self.out.append(data)


def test_pause_rejected_with_two_humans() -> None:
    async def run() -> None:
        room = Room("r2", "EFGH34", "PRIVATE",
                    RoomConfig(next_hand_delay=10.0, bot_levels=[None, None, 2, 3]), None)
        room.join("u1", "A", seat=0)
        room.join("u2", "B", seat=1)
        room.status = "ROUND_END"
        room._next_hand_deadline = time.time() + 10.0
        ws = FakeSocket()
        room.seats[0].sockets.append(ws)  # type: ignore[union-attr]

        await room.handle(0, {"type": "PAUSE_NEXT_HAND", "payload": {}})
        err = next(m for m in ws.out if m["type"] == "ERROR")
        assert err["payload"]["code"] == "FORBIDDEN"

    asyncio.run(run())


def test_solo_human_pauses_until_resume() -> None:
    async def run() -> None:
        cfg = RoomConfig(next_hand_delay=4.0, bot_delay=0.0, bot_levels=[None, 1, 2, 3])
        room = Room("r3", "HIJK56", "PRIVATE", cfg, None)
        room.join("u1", "Solo", seat=0)
        room.match = new_match(0, 1, ScoringRules(100, 50, None))
        room.status = "ROUND_END"
        room._next_hand_deadline = time.time() + 4.0
        room._spawn(room._next_hand_later(room.version))

        await room.handle(0, {"type": "PAUSE_NEXT_HAND", "payload": {}})
        assert room._next_hand_paused
        assert room._next_hand_remaining is not None
        await asyncio.sleep(2.5)
        assert room.status == "ROUND_END"

        await room.handle(0, {"type": "RESUME_NEXT_HAND", "payload": {}})
        assert not room._next_hand_paused
        assert room._next_hand_deadline is not None
        deadline = room._next_hand_deadline

        await asyncio.sleep(max(0.0, deadline - time.time()) + 0.5)
        assert room.status == "IN_GAME"

    asyncio.run(run())


def test_start_next_hand_now() -> None:
    async def run() -> None:
        cfg = RoomConfig(next_hand_delay=30.0, bot_delay=0.0, bot_levels=[None, 1, 2, 3])
        room = Room("r4", "LMNO78", "PRIVATE", cfg, None)
        room.join("u1", "Solo", seat=0)
        room.match = new_match(0, 1, ScoringRules(100, 50, None))
        room.status = "ROUND_END"
        room._next_hand_deadline = time.time() + 30.0
        room._spawn(room._next_hand_later(room.version))

        await room.handle(0, {"type": "START_NEXT_HAND_NOW", "payload": {}})
        await asyncio.sleep(0.5)
        assert room.status == "IN_GAME"

    asyncio.run(run())


def test_next_hand_pause_over_websocket(client) -> None:
    room = create(client, [None, 1, 2, 3], next_hand_delay=5)
    j = client.post(f"/api/v1/rooms/{room['room_id']}/join", json={"name": "我"}).json()
    with client.websocket_connect(f"/ws/game/{room['room_id']}?token={j['ws_token']}") as ws:
        ws.receive_json()
        client.post(f"/api/v1/rooms/{room['room_id']}/start")
        saw_next = False
        paused = False
        while True:
            msg = ws.receive_json()
            if msg["type"] == "NEXT_ROUND":
                if not paused:
                    pytest.fail("next hand started before pause")
                break
            if msg["type"] == "NEXT_HAND_IN":
                saw_next = True
                if not paused:
                    ws.send_json({"type": "PAUSE_NEXT_HAND"})
                if msg["payload"].get("paused"):
                    paused = True
                    break
            assert msg["type"] != "GAME_END"
            if msg["type"] == "ACTION_REQUEST" and msg["payload"]["player"] == j["seat"]:
                legal = msg["payload"]["legal_actions"]
                pick = next((a for a in legal if a["action_type"] == "PASS"), legal[0])
                ws.send_json({"type": "ACTION", "payload": pick})

        assert saw_next and paused
        time.sleep(2.5)
        ws.send_json({"type": "PING"})
        while True:
            msg = ws.receive_json()
            if msg["type"] == "NEXT_ROUND":
                pytest.fail("countdown ran while paused")
            if msg["type"] == "PONG":
                break

        ws.send_json({"type": "START_NEXT_HAND_NOW"})
        while (msg := ws.receive_json())["type"] != "NEXT_ROUND":
            pass