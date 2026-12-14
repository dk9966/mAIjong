"""Post-game review: compare a human seat's decisions to the Lv5 rule teacher on a saved replay."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from ai.agents import LEVEL5_PARAMS
from ai.agents.rule_agent import RuleAgent
from ai.danger import suspected_threats
from ai.explainability.candidate_scorer import score_all_discards
from backend.hints.llm_provider import shanten_text, template_explain
from backend.replay import ReplayError, _header, _start
from engine import tiles
from engine.actions import Action, ActionType, decode_action, encode_action
from engine.game import GameState, Phase, apply_action, get_legal_actions
from engine.hand import MeldType

_CALL_WORDS = {
    ActionType.PON: "碰",
    ActionType.KONG: "槓",
    ActionType.HU: "胡",
    ActionType.PASS: "過",
    ActionType.CHI_LOW: "吃",
    ActionType.CHI_MID: "吃",
    ActionType.CHI_HIGH: "吃",
    ActionType.DISCARD: "打出",
    ActionType.TING: "打出並宣告聽牌",
}


def _action_label(a: Action) -> str:
    word = _CALL_WORDS.get(a.type, a.type.value)
    return f"{word} {tiles.name(a.tile)}" if a.tile is not None else word


def _expert() -> RuleAgent:
    return RuleAgent(0.0, 0, params=LEVEL5_PARAMS)


def _same(a: Action, b: Action) -> bool:
    return a.type == b.type and a.tile == b.tile


@dataclass
class _Step:
    frame_index: int
    kind: str
    verdict: str
    severity: float
    reason: str
    chosen: dict[str, Any]
    suggested: dict[str, Any]
    costly: bool
    position: dict[str, Any]
    rank: int | None = None
    candidates: list[dict[str, Any]] | None = None


def _river_log(state: GameState) -> list[list[dict[str, Any]]]:
    """Per seat, discards in order; tiles claimed off the river stay listed with claimed=True."""
    rivers: list[list[dict[str, Any]]] = [[] for _ in range(4)]
    drawn: list[int | None] = [None] * 4
    for ev in state.events:
        p, kind = ev.get("player"), ev.get("type")
        if p is None:
            continue
        if kind == "DRAW":
            drawn[p] = ev.get("tile")
        elif kind in ("DISCARD", "TING"):
            t = ev["tile"]
            rivers[p].append({"tile": t, "claimed": False, "tsumogiri": drawn[p] == t})
            drawn[p] = None
        elif kind in ("PON", "CHI") or (kind == "KONG" and ev.get("kind") == "MING_KONG"):
            src, t = ev.get("from"), ev.get("tile")
            if src is not None and t is not None:
                for entry in reversed(rivers[src]):
                    if not entry["claimed"] and entry["tile"] == t:
                        entry["claimed"] = True
                        break
            drawn[p] = None
    return rivers


def _step_position(
    state: GameState, seat: int, chosen: Action, suggested: Action,
) -> dict[str, Any]:
    """Table snapshot visible to `seat` at a decision (before the action is applied)."""
    hand = sorted(state.hands[seat])
    last_draw = state.last_draw if state.turn == seat and state.phase is Phase.DISCARD else None
    melds = []
    for m in state.melds[seat]:
        melds.append({
            "type": m.type.value,
            "tiles": list(m.tiles),
            "called": m.called,
            "from_player": m.from_player,
        })
    opp_melds = []
    for p in range(4):
        if p == seat:
            continue
        row = []
        for m in state.melds[p]:
            hidden = m.type is MeldType.AN_KONG and state.phase is not Phase.ENDED
            row.append({
                "type": m.type.value,
                "tiles": [None] * 4 if hidden else list(m.tiles),
                "called": None if hidden else m.called,
                "from_player": m.from_player,
            })
        opp_melds.append({"seat": p, "melds": row})
    last_discard = None
    if state.last_discard is not None:
        who, tile = state.last_discard
        last_discard = {"seat": who, "tile": tile}
    return {
        "hand": hand,
        "last_draw": last_draw,
        "melds": melds,
        "flowers": list(state.flowers[seat]),
        "opponent_melds": opp_melds,
        "rivers": _river_log(state),
        "river_seat_winds": [state.seat_wind(p) for p in range(4)],
        "last_discard": last_discard,
        "seat_wind": state.seat_wind(seat),
        "round_wind": state.round_wind,
        "highlight_chosen": chosen.tile,
        "highlight_suggested": suggested.tile,
    }


def _threat_level(state: GameState, seat: int) -> bool:
    if any(state.declared_ting[p] for p in range(4) if p != seat):
        return True
    P = LEVEL5_PARAMS
    return bool(suspected_threats(state, seat, P.threat_melds, P.threat_turn))


def _discard_severity(
    state: GameState, seat: int, best: dict[str, Any], mine: dict[str, Any],
) -> float:
    sev = 0.0
    if mine["shanten_after"] > best["shanten_after"]:
        sev += 3.0 * (mine["shanten_after"] - best["shanten_after"])
    elif mine["uke_count"] < best["uke_count"] - 1:
        sev += min(3.0, (best["uke_count"] - mine["uke_count"]) / 4.0)
    if mine["danger"] > best["danger"] + 0.2 and _threat_level(state, seat):
        sev += 2.5 * (mine["danger"] - best["danger"])
    elif mine["danger"] >= 0.55 and best["danger"] <= 0.35 and _threat_level(state, seat):
        sev += 1.5
    return round(sev, 2)


def _discard_reason(state: GameState, seat: int, best: dict[str, Any], mine: dict[str, Any],
                    rank: int) -> str:
    if rank == 1:
        return "和高手相同的打牌選擇。"
    if mine["shanten_after"] > best["shanten_after"]:
        return (f"打 {mine['name']} 會讓手牌退到{shanten_text(mine['shanten_after'])}，"
                f"建議改打 {best['name']}（{shanten_text(best['shanten_after'])}）。")
    if mine["uke_count"] < best["uke_count"] - 2:
        return (
            f"同樣是{shanten_text(mine['shanten_after'])}，但打 {mine['name']} 只剩 "
            f"{mine['uke_count']} 張有效進張，高手會打 {best['name']}（{best['uke_count']} 張）。"
        )
    if mine["danger"] > best["danger"] + 0.25 and _threat_level(state, seat):
        return (f"對手看起來快要胡了，打 {mine['name']} 放槍風險較高；高手會先打較安全的 "
                f"{best['name']}。")
    if best.get("can_declare") and not mine.get("can_declare") and mine["tile"] != best["tile"]:
        return f"這裡可以宣告聽牌（打 {best['name']}），但你選了 {mine['name']}。"
    base = template_explain([best, mine] if mine["tile"] != best["tile"] else [best], mine["tile"])
    return base or f"高手會打 {best['name']}，你打了 {mine['name']}。"


def _call_severity(state: GameState, seat: int, expert: Action, chosen: Action,
                    legal: list[Action]) -> float:
    if _same(expert, chosen):
        return 0.0
    if expert.type is ActionType.HU and chosen.type is not ActionType.HU:
        return 10.0
    if chosen.type is ActionType.PASS and expert.type is not ActionType.PASS:
        counts = tiles.to_counts(state.hands[seat])
        base = len(state.melds[seat])
        from engine.shanten import shanten
        chi = (ActionType.CHI_LOW, ActionType.CHI_MID, ActionType.CHI_HIGH)
        if expert.type in (ActionType.PON, *chi):
            return 2.5 if shanten(counts, base) >= 2 else 1.5
        return 2.0
    if chosen.type is ActionType.DISCARD or chosen.type is ActionType.TING:
        return 0.0
    return 1.0 if len(legal) > 1 else 0.0


def _call_reason(expert: Action, chosen: Action) -> str:
    if _same(expert, chosen):
        return f"和高手一樣選擇「{_action_label(expert)}」。"
    if expert.type is ActionType.HU and chosen.type is not ActionType.HU:
        return f"這裡可以胡牌，高手會胡；你選了「{_action_label(chosen)}」。"
    if chosen.type is ActionType.PASS and expert.type is not ActionType.PASS:
        return f"高手會「{_action_label(expert)}」，你選擇過牌。"
    return f"高手會「{_action_label(expert)}」，你選了「{_action_label(chosen)}」。"


def _analyze_discard(state: GameState, seat: int, action: Action) -> _Step:
    expert_agent = _expert()
    legal = get_legal_actions(state, seat)
    suggested = expert_agent.act(state, seat, legal)
    cands = [c.to_dict() for c in score_all_discards(state, seat, expert_agent)]
    assert action.tile is not None
    rank = next((i for i, c in enumerate(cands) if c["tile"] == action.tile), len(cands) - 1) + 1
    mine = cands[rank - 1]
    sug_tile = suggested.tile
    best = next((c for c in cands if c["tile"] == sug_tile), cands[0])
    same = _same(action, suggested)
    good = same or (
        mine["shanten_after"] == best["shanten_after"]
        and mine["uke_count"] >= 0.9 * best["uke_count"]
        and mine["danger"] <= best["danger"] + 0.25
    )
    verdict = "best" if same else "good" if good else "worse"
    severity = 0.0 if verdict != "worse" else _discard_severity(state, seat, best, mine)
    reason = _discard_reason(state, seat, best, mine, rank if not same else 1)
    costly = verdict == "worse" and severity >= 1.0
    return _Step(
        frame_index=0,
        kind="discard",
        verdict=verdict,
        severity=severity,
        reason=reason,
        chosen=action.to_dict(),
        suggested=suggested.to_dict(),
        costly=costly,
        position=_step_position(state, seat, action, suggested),
        rank=rank,
        candidates=cands[:6],
    )


def _action_from_dict(d: dict[str, Any]) -> Action:
    tile = d.get("tile")
    return Action(ActionType(str(d["action_type"])), None if tile is None else int(tile))


def _analyze_response(state: GameState, seat: int, action: Action) -> _Step:
    legal = get_legal_actions(state, seat)
    expert = _expert().act(state, seat, legal)
    same = _same(expert, action)
    verdict = "best" if same else "worse"
    severity = _call_severity(state, seat, expert, action, legal)
    costly = verdict == "worse" and severity >= 1.5
    return _Step(
        frame_index=0,
        kind="call",
        verdict=verdict,
        severity=severity,
        reason=_call_reason(expert, action),
        chosen=action.to_dict(),
        suggested=expert.to_dict(),
        costly=costly,
        position=_step_position(state, seat, action, expert),
    )


def _verdict_points(verdict: str) -> float:
    return {"best": 1.0, "good": 0.75, "worse": 0.0}.get(verdict, 0.5)


def _loss_attribution(steps: list[_Step], point_delta: int) -> str:
    if point_delta >= 0:
        return "neutral"
    mistake_load = sum(s.severity for s in steps if s.verdict == "worse")
    costly = sum(1 for s in steps if s.costly)
    if mistake_load >= 6.0 or costly >= 3:
        return "mostly_decisions"
    if mistake_load <= 2.0 and costly == 0:
        return "mostly_luck"
    return "mixed"


def analyze_review(records: list[dict[str, Any]], seat: int) -> dict[str, Any]:
    """Walk a stored replay and review every non-forced decision at `seat`."""
    meta, actions = _header(records)
    seats = meta.get("seats") or []
    if not (0 <= seat < 4):
        raise ReplayError("seat must be 0..3")
    st = seats[seat] if seat < len(seats) else None
    if st is None:
        raise ReplayError("empty seat")
    state = _start(meta)
    steps: list[_Step] = []
    frame_index = 0
    for i, (actor, aid) in enumerate(actions, start=1):
        action = decode_action(aid)
        if actor == seat:
            legal = get_legal_actions(state, seat)
            if len(legal) > 1:
                if action.type in (ActionType.DISCARD, ActionType.TING):
                    step = _analyze_discard(state, seat, action)
                else:
                    step = _analyze_response(state, seat, action)
                step.frame_index = i
                steps.append(step)
        state, _ = apply_action(state, actor, action)
        frame_index = i
    if state.phase is not Phase.ENDED:
        raise ReplayError("hand did not finish")
    result = meta.get("result") or state.result
    payments = (result or {}).get("payments") or [0, 0, 0, 0]
    point_delta = int(payments[seat]) if seat < len(payments) else 0
    scored = [_verdict_points(s.verdict) for s in steps]
    accuracy = round(100.0 * sum(scored) / len(scored), 1) if scored else 100.0
    mistakes = sorted([s for s in steps if s.verdict == "worse"], key=lambda s: -s.severity)
    top = mistakes[:3]
    return {
        "seat": seat,
        "is_human": not bool(st.get("is_bot")),
        "player_name": st.get("name"),
        "accuracy": accuracy,
        "decisions": len(steps),
        "mistake_count": len(mistakes),
        "point_delta": point_delta,
        "loss_attribution": _loss_attribution(steps, point_delta),
        "biggest_mistakes": [
            {
                "frame_index": s.frame_index,
                "reason": s.reason,
                "severity": s.severity,
                "chosen": s.chosen,
                "suggested": s.suggested,
            }
            for s in top
        ],
        "steps": [
            {
                "frame_index": s.frame_index,
                "kind": s.kind,
                "verdict": s.verdict,
                "severity": s.severity,
                "costly": s.costly,
                "reason": s.reason,
                "chosen": s.chosen,
                "suggested": s.suggested,
                "rank": s.rank,
                "candidates": s.candidates,
                "chosen_id": encode_action(_action_from_dict(s.chosen)),
                "suggested_id": encode_action(_action_from_dict(s.suggested)),
                "position": s.position,
            }
            for s in steps
        ],
        "frames": frame_index + 1,
    }
