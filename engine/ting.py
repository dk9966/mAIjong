"""Tenpai detection, waiting tiles, and discards that leave the hand tenpai."""

from __future__ import annotations

from engine.shanten import shanten, shanten_after_discards, uke_ire


def is_tenpai(hand_34: list[int], n_melds: int) -> bool:
    """For a 3n+1 concealed part."""
    return shanten(hand_34, n_melds) == 0


def waiting_tiles(hand_34: list[int], n_melds: int) -> list[int]:
    """Winning tiles of a tenpai 3n+1 hand ([] if not tenpai)."""
    if shanten(hand_34, n_melds) != 0:
        return []
    return uke_ire(hand_34, n_melds)


def tenpai_discards(hand_34: list[int], n_melds: int) -> list[int]:
    """Tiles of a 3n+2 hand whose discard leaves the hand tenpai."""
    return [t for t, sh in shanten_after_discards(hand_34, n_melds).items() if sh == 0]


def tenpai_check_counts(
    hand: list[int],
    *,
    pending_draw: int | None = None,
) -> list[int]:
    """Concealed tile counts for tenpai (3n+1); set aside the fresh draw on a 3n+2 discard turn."""
    from engine import tiles

    h = list(hand)
    if len(h) % 3 == 2 and pending_draw is not None and pending_draw in h:
        h.remove(pending_draw)
    return tiles.to_counts(h)


def is_seat_tenpai(
    hand: list[int],
    n_melds: int,
    *,
    pending_draw: int | None = None,
) -> bool:
    """Whether the seat is one tile away from a complete hand, melds and flowers excluded."""
    return is_tenpai(tenpai_check_counts(hand, pending_draw=pending_draw), n_melds)
