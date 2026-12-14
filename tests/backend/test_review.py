from tests.backend.conftest import auth, register
from tests.backend.test_rooms_ws import create, play_until_game_end


def test_hand_review_endpoint(client):
    token, user = register(client)
    room = create(client, [None, 1, 2, 3], token)
    j = client.post(f"/api/v1/rooms/{room['room_id']}/join", json={}, headers=auth(token)).json()
    with client.websocket_connect(f"/ws/game/{room['room_id']}?token={j['ws_token']}") as ws:
        ws.receive_json()
        client.post(f"/api/v1/rooms/{room['room_id']}/start", headers=auth(token))
        play_until_game_end(ws, j["seat"], [])

    gid = client.get(f"/api/v1/users/{user['id']}/games").json()[0]["id"]
    seat = j["seat"]
    review = client.get(f"/api/v1/games/{gid}/review?seat={seat}").json()
    assert review["seat"] == seat
    assert review["is_human"] is True
    assert 0 <= review["accuracy"] <= 100
    assert review["decisions"] >= 1
    assert isinstance(review["steps"], list)
    assert review["loss_attribution"] in {"neutral", "mostly_decisions", "mostly_luck", "mixed"}
    if review["steps"]:
        step = review["steps"][0]
        assert "frame_index" in step and step["frame_index"] >= 1
        assert step["chosen"] and step["suggested"]
        assert "reason" in step
        pos = step["position"]
        assert isinstance(pos["hand"], list) and len(pos["hand"]) >= 1
        assert len(pos["rivers"]) == 4
        assert "highlight_chosen" in pos and "highlight_suggested" in pos
    frames = client.get(f"/api/v1/games/{gid}/frames").json()["frames"]
    for step in review["steps"]:
        assert 0 < step["frame_index"] < len(frames)

    assert client.get("/api/v1/games/nope/review?seat=0").status_code == 404
    assert client.get(f"/api/v1/games/{gid}/review?seat=9").status_code == 422


def test_review_step_fields_for_bot_seat(client):
    token, user = register(client, name="bob")
    room = create(client, [None, 5, 5, 5], token)
    j = client.post(f"/api/v1/rooms/{room['room_id']}/join", json={}, headers=auth(token)).json()
    with client.websocket_connect(f"/ws/game/{room['room_id']}?token={j['ws_token']}") as ws:
        ws.receive_json()
        client.post(f"/api/v1/rooms/{room['room_id']}/start", headers=auth(token))
        play_until_game_end(ws, j["seat"], [])

    gid = client.get(f"/api/v1/users/{user['id']}/games").json()[0]["id"]
    review = client.get(f"/api/v1/games/{gid}/review?seat=1").json()
    assert review["is_human"] is False
    assert all(s["verdict"] in ("best", "good", "worse") for s in review["steps"])
    assert all("chosen_id" in s and "suggested_id" in s for s in review["steps"])
