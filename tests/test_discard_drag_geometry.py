"""Mirrors frontend/lib/discardDrag.ts overlap math for discard targeting."""


def discard_target_rect(cx: float, cy: float, L: float, H: float, hand_block: float) -> dict:
    x = cx - L / 2
    y = cy - L / 2
    hand_top = H - hand_block
    bottom = min(y + L, hand_top)
    return {"x": x, "y": y, "w": L, "h": max(0.0, bottom - y)}


def intersection_area(a: dict, b: dict) -> float:
    left = max(a["x"], b["x"])
    top = max(a["y"], b["y"])
    right = min(a["x"] + a["w"], b["x"] + b["w"])
    bottom = min(a["y"] + a["h"], b["y"] + b["h"])
    if right <= left or bottom <= top:
        return 0.0
    return (right - left) * (bottom - top)


def tile_overlap_fraction(tile: dict, target: dict) -> float:
    area = tile["w"] * tile["h"]
    if area <= 0:
        return 0.0
    return intersection_area(tile, target) / area


def test_tile_half_overlap_threshold() -> None:
    g = discard_target_rect(cx=400, cy=300, L=200, H=700, hand_block=120)
    # Half the tile sits left of the target's left edge: 30 px inside of 60 px width.
    tile = {"x": 270, "y": 250, "w": 60, "h": 80}
    assert tile_overlap_fraction(tile, g) == 0.5


def test_hand_zone_clips_target() -> None:
    g = discard_target_rect(cx=200, cy=300, L=180, H=500, hand_block=200)
    assert g["h"] == 90  # play square would end at 390 but hand starts at 300
    assert g["y"] + g["h"] == 300


def test_tile_fully_outside_target() -> None:
    g = discard_target_rect(cx=300, cy=300, L=200, H=600, hand_block=100)
    tile = {"x": 50, "y": 50, "w": 60, "h": 80}
    assert tile_overlap_fraction(tile, g) == 0.0
