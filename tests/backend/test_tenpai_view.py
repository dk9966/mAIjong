"""Tenpai flags on STATE_UPDATE match engine ting logic (melds and fresh draws)."""

from __future__ import annotations

from ai.agents import RuleAgent
from backend.ws.view import masked_state
from engine import tiles
from engine.actions import ActionType
from engine.game import GameState, Phase, acting_players, apply_action, get_legal_actions, new_game
from engine.hand import Meld, MeldType
from engine.ting import is_seat_tenpai

P = tiles.parse
A = ActionType

TENPAI_6S = "123m 456m 789m 111p 57s 東東"
SHANPON = "123m 456m 789m 111p 東東 中中"


def _hand(spec: str | list[int]) -> list[int]:
    return sorted(P(spec) if isinstance(spec, str) else spec)


def build(
    hands: list[str | list[int]],
    *,
    turn: int = 0,
    melds: list[list[Meld]] | None = None,
    last_draw: str | None = None,
) -> GameState:
    s = GameState(
        game_id="t",
        round_wind=0,
        dealer=0,
        dealer_streak=0,
        turn=turn,
        phase=Phase.DISCARD,
        hands=[_hand(h) for h in hands],
        melds=melds or [[] for _ in range(4)],
        flowers=[[] for _ in range(4)],
        discards=[[] for _ in range(4)],
        scores=[0, 0, 0, 0],
        declared_ting=[False] * 4,
        pass_lock=[False] * 4,
        pon_lock=[False] * 4,
        wall=P("東南西北中發白" * 20),
        reserve=16,
        n_discards=[1, 1, 1, 1],
        n_draws=[1, 1, 1, 1],
        last_draw=P(last_draw)[0] if last_draw else None,
    )
    return s


def test_masked_state_tenpai_matches_engine():
    far = "東 南 西 北 中 發 白 1m 9m 1p 9p 1s 9s 東 南 西"
    s = build([TENPAI_6S, far, far, far])
    view = masked_state(s, 0)
    for p in range(4):
        pd = s.last_draw if s.turn == p else None
        expected = is_seat_tenpai(s.hands[p], len(s.melds[p]), pending_draw=pd)
        assert view["players"][p]["tenpai"] == expected
    assert view["players"][0]["tenpai"] is True
    assert not view["players"][1]["tenpai"]


def test_tenpai_with_exposed_melds():
    melds = [
        [],
        [
            Meld(MeldType.PON, P("111p"), called=P("1p")[0], from_player=0),
            Meld(MeldType.PON, P("222p"), called=P("2p")[0], from_player=0),
        ],
        [],
        [],
    ]
    s = build(
        [TENPAI_6S, "123m 456s 99p 55p", "1m" * 10, "1m" * 10],
        melds=melds,
        turn=1,
    )
    assert masked_state(s, 0)["players"][1]["tenpai"] is True


def test_fresh_draw_set_aside_stays_tenpai():
    """A draw that is not a wait should not clear tenpai on the discard turn."""
    hand = sorted(P(TENPAI_6S) + P("北"))
    far = "東 南 西 北 中 發 白 1m 9m 1p 9p 1s 9s 東 南 西"
    s = build([hand, far, far, far], turn=0, last_draw="北")
    assert is_seat_tenpai(s.hands[0], 0, pending_draw=s.last_draw)
    assert masked_state(s, 0)["players"][0]["tenpai"] is True


def test_tenpai_recomputed_after_discard():
    s = new_game(seed=42)
    ready_seen = False
    for _ in range(500):
        if s.phase is Phase.ENDED:
            break
        view = masked_state(s, 0)
        for p in range(4):
            pd = s.last_draw if s.turn == p and s.phase is Phase.DISCARD else None
            assert view["players"][p]["tenpai"] == is_seat_tenpai(
                s.hands[p], len(s.melds[p]), pending_draw=pd,
            )
            ready_seen |= view["players"][p]["tenpai"]
        p = acting_players(s)[0]
        s, _ = apply_action(
            s, p, RuleAgent(0.0, 7).act(s, p, get_legal_actions(s, p)),
        )
    assert ready_seen
