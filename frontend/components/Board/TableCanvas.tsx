"use client";

import { Application, Container, Graphics, Sprite, Texture, type FederatedPointerEvent } from "pixi.js";
import { useEffect, useRef } from "react";
import type { GameView, MeldView, PlayerView } from "@/lib/protocol";
import {
  DISCARD_OVERLAP,
  DRAG_THRESHOLD_PX,
  discardTargetRect,
  tileOverlapFraction,
} from "@/lib/discardDrag";
import { sfx } from "@/lib/sfx";
import { type TableLayout, relSeat, tableLayout } from "@/lib/tableLayout";
import { TILE_H, TILE_W, ensureTileFont, tileBack, tileCanvas } from "@/lib/tilePainter";
import { useLocale } from "@/lib/i18n";
import { useAccount } from "@/store/accountStore";
import { useBotSpeed } from "@/lib/botSpeed";
import { useGame } from "@/store/gameStore";

const COLORS = {
  cyan: 0x38d0ff,
  gold: 0xffcc3d,
  shadow: 0x050619,
};

type Textures = Map<number | "back", Texture> & { back?: string };

function buildTextures(font: string): Textures {
  const map: Textures = new Map();
  for (let id = 0; id < 42; id++) map.set(id, Texture.from(tileCanvas(id, font, 3)));
  map.set("back", Texture.from(tileCanvas(null, font, 3)));
  map.back = tileBack();
  return map;
}

/** Reuses tile sprites across redraws instead of re-creating ~150 per state update
 * (SPEC P11-7). Sprites are reset to defaults when taken from the pool. */
export class SpritePool {
  private free: Sprite[] = [];
  private used: Sprite[] = [];
  created = 0;

  get(texture: Texture): Sprite {
    let s = this.free.pop();
    if (!s) {
      s = new Sprite();
      this.created += 1;
    }
    s.texture = texture;
    s.alpha = 1;
    s.rotation = 0;
    s.visible = true;
    s.tint = 0xffffff;
    s.eventMode = "passive";
    s.cursor = "default";
    s.removeAllListeners();
    this.used.push(s);
    return s;
  }

  /** Detach every sprite handed out since the last call and make it available again. */
  releaseAll() {
    for (const s of this.used) {
      s.removeFromParent();
      s.removeAllListeners();
    }
    this.free.push(...this.used);
    this.used = [];
  }

  destroy() {
    this.releaseAll();
    for (const s of this.free) s.destroy();
    this.free = [];
  }

  get size() {
    return this.free.length + this.used.length;
  }
}

const pools = new WeakMap<Application, SpritePool>();
let pool = new SpritePool(); // the pool of the app being rendered (render() is synchronous)

function poolFor(app: Application): SpritePool {
  let p = pools.get(app);
  if (!p) {
    p = new SpritePool();
    pools.set(app, p);
  }
  return p;
}

function tileSprite(tex: Textures, id: number | null, w: number): Sprite {
  const s = pool.get(tex.get(id === null ? "back" : id)!);
  s.width = w;
  s.height = (w * TILE_H) / TILE_W;
  return s;
}

/** Per-app memory of the last frame, to animate what changed (new discard, new draw). */
interface Memory {
  gameId: string | null;
  rivers: number[];
  handLen: number;
  generation: number;
}
const memories = new WeakMap<Application, Memory>();

const TABLE_LAYER = "mai-table";
const DRAG_LAYER = "mai-drag";

function stageLayers(app: Application): { table: Container; drag: Container } {
  let table = app.stage.children.find((c) => c.label === TABLE_LAYER) as Container | undefined;
  let drag = app.stage.children.find((c) => c.label === DRAG_LAYER) as Container | undefined;
  if (!table) {
    table = new Container();
    table.label = TABLE_LAYER;
    app.stage.addChild(table);
  }
  if (!drag) {
    drag = new Container();
    drag.label = DRAG_LAYER;
    app.stage.addChild(drag);
  }
  drag.zIndex = 1;
  table.zIndex = 0;
  app.stage.sortableChildren = true;
  return { table, drag };
}

interface DragState {
  tile: number;
  slot: number | "drawn";
  sprite: Sprite;
  shadow: Graphics;
  zone: Graphics;
  originX: number;
  originY: number;
  tileW: number;
  tileH: number;
  liftY: number;
  pointerId: number;
  dragging: boolean;
  snapping: boolean;
  startX: number;
  startY: number;
  layout: TableLayout;
  onTile: (tile: number) => void;
}

const dragSessions = new WeakMap<Application, DragState | null>();
const redrawHooks = new WeakMap<Application, () => void>();

function clearDragVisual(dragLayer: Container) {
  dragLayer.removeChildren().forEach((ch) => ch.destroy());
}

function endDragSession(app: Application) {
  const sess = dragSessions.get(app);
  if (sess?.sprite && !sess.sprite.destroyed) {
    sess.sprite.removeAllListeners();
  }
  dragSessions.set(app, null);
  clearDragVisual(stageLayers(app).drag);
  redrawHooks.get(app)?.();
}

function commitDiscard(tile: number): boolean {
  const cur = useGame.getState();
  const plain = cur.legal.find((a) => a.action_type === "DISCARD" && a.tile === tile);
  if (plain) {
    cur.act(plain);
    return true;
  }
  return false;
}

function discardOverlap(sprite: Sprite, g: TableLayout): number {
  const target = discardTargetRect(g);
  return tileOverlapFraction(
    { x: sprite.x, y: sprite.y, w: sprite.width, h: sprite.height },
    target,
  );
}

function drawDragZone(gfx: Graphics, g: TableLayout, active: boolean) {
  const t = discardTargetRect(g);
  gfx.clear();
  if (!active) return;
  gfx.roundRect(t.x, t.y, t.w, t.h, 14)
    .fill({ color: 0x38d0ff, alpha: 0.12 })
    .stroke({ width: 2.5, color: 0x38d0ff, alpha: 0.55 });
}

function snapTileHome(app: Application, sess: DragState, mem: Memory, onDone: () => void) {
  if (reducedMotion()) {
    onDone();
    return;
  }
  sess.snapping = true;
  const s = sess.sprite;
  const sh = sess.shadow;
  const fromX = s.x;
  const fromY = s.y;
  const toX = sess.originX;
  const toY = sess.originY;
  const w = sess.tileW;
  const h = sess.tileH;
  const gen = mem.generation;
  let t = 0;
  const step = (ticker: { deltaMS: number }) => {
    if (mem.generation !== gen || s.destroyed) {
      app.ticker.remove(step);
      onDone();
      return;
    }
    t = Math.min(1, t + ticker.deltaMS / 180);
    const e = 1 - (1 - t) ** 3;
    s.x = fromX + (toX - fromX) * e;
    s.y = fromY + (toY - fromY) * e;
    s.width = w;
    s.height = h;
    s.alpha = 1;
    s.tint = 0xffffff;
    if (sh && !sh.destroyed) {
      sh.x = s.x + 4;
      sh.y = s.y + 10;
      sh.alpha = 0.35 * (1 - e);
    }
    if (t >= 1) {
      app.ticker.remove(step);
      onDone();
    }
  };
  app.ticker.add(step);
}

function attachTilePointer(
  app: Application,
  mem: Memory,
  dragLayer: Container,
  s: Sprite,
  t: number,
  slot: number | "drawn",
  restY: number,
  g: TableLayout,
  playable: boolean,
  onTile: (tile: number) => void,
) {
  let startX = 0;
  let startY = 0;
  let tracking = false;

  const finish = (globalX: number, globalY: number) => {
    app.stage.off("globalpointermove", onMove);
    app.stage.off("pointerup", onUp);
    app.stage.off("pointerupoutside", onUp);
    app.stage.off("pointercancel", onUp);
    const sess = dragSessions.get(app);
    if (!sess || sess.tile !== t) {
      tracking = false;
      return;
    }
    if (!sess.dragging) {
      app.stage.eventMode = "passive";
      dragSessions.set(app, null);
      tracking = false;
      const dx = globalX - startX;
      const dy = globalY - startY;
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
        const isSel = useGame.getState().selected === t;
        if (!isSel) sfx.select();
        onTile(t);
      }
      return;
    }
    const over = discardOverlap(sess.sprite, sess.layout);
    const stillPlayable = useGame.getState().legal.some(
      (a) => a.action_type === "DISCARD" && a.tile === t,
    );
    app.stage.eventMode = "passive";
    if (over > DISCARD_OVERLAP && stillPlayable && commitDiscard(t)) {
      endDragSession(app);
      tracking = false;
      return;
    }
    snapTileHome(app, sess, mem, () => endDragSession(app));
    tracking = false;
  };

  const sessPointer = (e: FederatedPointerEvent) =>
    tracking && dragSessions.get(app)?.pointerId === e.pointerId;

  const onMove = (e: FederatedPointerEvent) => {
    if (!tracking) return;
    const sess = dragSessions.get(app);
    if (!sess || sess.pointerId !== e.pointerId) return;
    if (!sess.dragging) {
      const dx = e.globalX - startX;
      const dy = e.globalY - startY;
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      sess.dragging = true;
      const ghost = new Sprite(s.texture);
      ghost.anchor.set(0, 0);
      ghost.width = sess.tileW * 1.06;
      ghost.height = sess.tileH * 1.06;
      ghost.eventMode = "none";
      sess.sprite = ghost;
      dragLayer.addChild(sess.shadow);
      dragLayer.addChild(sess.zone);
      dragLayer.addChild(ghost);
      ghost.x = sess.originX;
      ghost.y = sess.originY - sess.liftY;
      sess.shadow.clear().roundRect(0, 0, sess.tileW, sess.tileH, 8)
        .fill({ color: COLORS.shadow, alpha: 0.45 });
      sess.shadow.x = ghost.x + 5;
      sess.shadow.y = ghost.y + 12;
    }
    const ghost = sess.sprite;
    ghost.x = e.globalX - ghost.width / 2;
    ghost.y = e.globalY - ghost.height / 2 - sess.liftY * 0.35;
    sess.shadow.x = ghost.x + 5;
    sess.shadow.y = ghost.y + 12;
    const over = discardOverlap(ghost, sess.layout);
    const ready = over > DISCARD_OVERLAP;
    drawDragZone(sess.zone, sess.layout, ready);
    ghost.tint = ready ? 0xd8fff8 : 0xffffff;
  };

  const onUp = (e: FederatedPointerEvent) => {
    if (sessPointer(e)) finish(e.globalX, e.globalY);
  };

  s.on("pointerdown", (e: FederatedPointerEvent) => {
    if (!playable || tracking) return;
    const existing = dragSessions.get(app);
    if (existing?.dragging || existing?.snapping) return;
    e.stopPropagation();
    tracking = true;
    startX = e.globalX;
    startY = e.globalY;
    const zone = new Graphics();
    const shadow = new Graphics();
    dragSessions.set(app, {
      tile: t,
      slot,
      sprite: s,
      shadow,
      zone,
      originX: s.x,
      originY: restY,
      tileW: s.width,
      tileH: s.height,
      liftY: Math.max(14, s.height * 0.18),
      pointerId: e.pointerId,
      dragging: false,
      snapping: false,
      startX,
      startY,
      layout: g,
      onTile,
    });
    app.stage.eventMode = "static";
    app.stage.on("globalpointermove", onMove);
    app.stage.on("pointerup", onUp);
    app.stage.on("pointerupoutside", onUp);
    app.stage.on("pointercancel", onUp);
  });
}

/** Tween a sprite from an offset to its resting place; stops if the scene is redrawn. */
function tweenIn(app: Application, mem: Memory, s: Sprite, from: { dx: number; dy: number; scale?: number },
  ms: number) {
  const gen = mem.generation;
  const toX = s.x;
  const toY = s.y;
  const w = s.width;
  const h = s.height;
  const k0 = from.scale ?? 1;
  let t = 0;
  const step = (ticker: { deltaMS: number }) => {
    if (mem.generation !== gen || s.destroyed) {
      app.ticker.remove(step);
      return;
    }
    t = Math.min(1, t + ticker.deltaMS / ms);
    const e = 1 - (1 - t) ** 3;
    const k = k0 + (1 - k0) * e;
    s.width = w * k;
    s.height = h * k;
    s.x = toX + from.dx * (1 - e) - (w * k - w) / 2;
    s.y = toY + from.dy * (1 - e) - (h * k - h) / 2;
    s.alpha = Math.min(1, 0.3 + e);
    if (t >= 1) app.ticker.remove(step);
  };
  step({ deltaMS: 0 });
  app.ticker.add(step);
}

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Breathe a frame's opacity until the scene is redrawn (the latest discard). */
function pulse(app: Application, mem: Memory, gfx: Graphics) {
  if (reducedMotion()) return;
  const gen = mem.generation;
  let t = 0;
  const step = (ticker: { deltaMS: number }) => {
    if (mem.generation !== gen || gfx.destroyed) {
      app.ticker.remove(step);
      return;
    }
    t += ticker.deltaMS / 1000;
    gfx.alpha = 0.55 + 0.45 * Math.cos(t * Math.PI * 1.25);
  };
  app.ticker.add(step);
}

function outline(c: Container, s: Sprite, color: number, width = 2.5) {
  c.addChild(new Graphics().roundRect(s.x - 1.5, s.y - 1.5, s.width + 3, s.height + 3, 6)
    .stroke({ width, color, alpha: 0.95 }));
}

/** Draws melds left→right starting at x; returns the x after the last meld.
 * Concealed kongs show their two outer tiles face down (all four for opponents). */
function drawMelds(c: Container, tex: Textures, melds: MeldView[], x: number, y: number, w: number,
  highlight: number | null): number {
  for (const m of melds) {
    m.tiles.forEach((t, i) => {
      const faceDown = t === null || (m.type === "AN_KONG" && (i === 0 || i === 3));
      const s = tileSprite(tex, faceDown ? null : t, w);
      s.x = x;
      s.y = y;
      c.addChild(s);
      if (!faceDown && t === highlight) outline(c, s, COLORS.cyan);
      x += w - 1;
    });
    x += w * 0.35;
  }
  return x;
}

interface Scene {
  view: GameView;
  selected: number | null;
  discardable: Set<number>;
  onTile: (tile: number) => void;
  animMs: (baseMs: number) => number;
}

function render(app: Application, tex: Textures, sc: Scene) {
  const { table: stage, drag: dragLayer } = stageLayers(app);
  const activeDrag = dragSessions.get(app);
  const hideSlot = activeDrag?.dragging || activeDrag?.snapping ? activeDrag.slot : null;
  pool = poolFor(app);
  pool.releaseAll(); // pooled tile sprites survive; containers and graphics are rebuilt
  stage.removeChildren().forEach((ch) => ch.destroy({ children: true }));
  if (!activeDrag?.dragging && !activeDrag?.snapping) {
    clearDragVisual(dragLayer);
  }
  let mem = memories.get(app);
  if (!mem || mem.gameId !== sc.view.game_id) {
    mem = { gameId: sc.view.game_id, rivers: sc.view.players.map((p) => p.discards.length),
      handLen: 0, generation: 0 };
    memories.set(app, mem);
  }
  mem.generation += 1;
  const g = tableLayout(app.screen.width, app.screen.height);
  const me = sc.view.you ?? 0;
  const last = sc.view.last_discard;

  for (const p of sc.view.players) {
    const rel = relSeat(p.seat, me);
    const area = new Container();
    area.x = g.cx;
    area.y = g.cy;
    area.rotation = (-rel * Math.PI) / 2;
    stage.addChild(area);
    drawRiver(app, mem, area, tex, p, g, !!last && last[0] === p.seat, sc.selected, sc.animMs);
    if (rel !== 0) drawOpponent(area, tex, p, g, sc.selected);
  }
  mem.rivers = sc.view.players.map((p) => p.discards.length);
  drawMyHand(app, mem, stage, dragLayer, tex, sc.view.players[me], sc, g, hideSlot);
}

function drawRiver(app: Application, mem: Memory, area: Container, tex: Textures, p: PlayerView,
  g: TableLayout, lastIsMine: boolean, highlight: number | null, animMs: (base: number) => number) {
  const perRow = 6;
  const w = g.sd;
  const h = g.sdH;
  const startX = -((perRow * w) / 2);
  const startY = g.L * 0.13;
  const isNew = p.discards.length === (mem.rivers[p.seat] ?? 0) + 1;
  p.discards.forEach((t, i) => {
    const s = tileSprite(tex, t, w);
    s.x = startX + (i % perRow) * w;
    s.y = startY + Math.floor(i / perRow) * (h - 3);
    if (p.tsumogiri?.[i]) s.tint = 0xb4b8cf; // tsumogiri: drawn and discarded straight away
    area.addChild(s);
    const newest = i === p.discards.length - 1;
    if (newest && lastIsMine) {
      const frame = new Graphics().roundRect(s.x - 2, s.y - 2, w + 4, h + 4, 6)
        .stroke({ width: 3, color: COLORS.gold, alpha: 0.95 });
      area.addChild(frame);
      pulse(app, mem, frame);
    } else if (t === highlight) {
      outline(area, s, COLORS.cyan);
    }
    // fly in from the player's hand
    if (newest && isNew) {
      tweenIn(app, mem, s, { dx: -s.x, dy: g.L * 0.42 - s.y, scale: 1.6 }, animMs(230));
    }
  });
}

function drawOpponent(area: Container, tex: Textures, p: PlayerView, g: TableLayout,
  highlight: number | null) {
  const w = g.sd * 0.98;
  const h = (w * TILE_H) / TILE_W;
  const y = g.L / 2 - h - 8;
  const meldCount = p.melds.reduce((n, m) => n + m.tiles.length, 0);
  const total = p.hand_count + meldCount + p.melds.length * 0.35;
  let x = -((total * (w - 1)) / 2);
  const handTiles = p.hand ?? Array(p.hand_count).fill(null);
  for (const t of handTiles) {
    const s = tileSprite(tex, t, w);
    s.x = x;
    s.y = y;
    area.addChild(s);
    x += w - 1;
  }
  x += w * 0.5;
  drawMelds(area, tex, p.melds, x, y, w, highlight);
  p.flowers.forEach((f, i) => {
    const s = tileSprite(tex, f, w * 0.72);
    // clear of the seat badges, which sit in the corners (0.4 L from the centre)
    s.x = -g.L / 2 + Math.max(12, g.L * 0.26) + i * (w * 0.72 - 1);
    s.y = y - h * 0.85;
    area.addChild(s);
  });
}

function drawMyHand(app: Application, mem: Memory, stage: Container, dragLayer: Container,
  tex: Textures, p: PlayerView, sc: Scene, g: TableLayout, hideSlot: number | "drawn" | null) {
  const hand = p.hand ?? [];
  const meldCount = p.melds.reduce((n, m) => n + m.tiles.length, 0);
  const lastDraw = sc.view.last_draw;
  let tiles = hand;
  let drawn: number | null = null;
  if (lastDraw !== null && sc.view.turn === p.seat && sc.view.phase === "DISCARD") {
    const idx = hand.lastIndexOf(lastDraw);
    if (idx >= 0) {
      tiles = [...hand.slice(0, idx), ...hand.slice(idx + 1)];
      drawn = lastDraw;
    }
  }
  const justDrew = drawn !== null && hand.length === mem.handLen + 1;
  mem.handLen = hand.length;
  // one row, or two on portrait phones; the fresh draw and the melds end the last row
  const split = g.handRows === 2 ? Math.ceil(tiles.length / 2) : tiles.length;
  const rows = g.handRows === 2 ? [tiles.slice(0, split), tiles.slice(split)] : [tiles];
  const tail = 1.4 + meldCount * 0.72 + p.melds.length * 0.3 + 0.5;
  const widest = Math.max(...rows.map((r, k) => r.length + (k === rows.length - 1 ? tail : 0)));
  // shrink the tiles so every row fits the width
  const w = Math.min(g.handW, (g.W - 16) / widest);
  const h = (w * TILE_H) / TILE_W;
  let x = 0;
  let y = 0;
  const selectedIdx = sc.selected === null ? -1 : tiles.indexOf(sc.selected);

  const place = (t: number, i: number | "drawn") => {
    if (i === hideSlot) {
      x += w;
      return;
    }
    const s = tileSprite(tex, t, w);
    const isSel = i === "drawn" ? sc.selected === t && selectedIdx === -1 : i === selectedIdx;
    s.x = x;
    s.y = isSel ? y - h * 0.28 : y;
    const playable = sc.discardable.has(t);
    if (sc.discardable.size > 0 && !playable) s.tint = 0x9aa0bf;
    stage.addChild(s);
    if (isSel) {
      stage.addChild(new Graphics().roundRect(s.x - 2, s.y - 2, w + 4, h + 4, 8)
        .stroke({ width: 3, color: COLORS.cyan }));
    }
    if (playable) {
      s.eventMode = "static";
      s.cursor = "pointer";
      const restY = s.y;
      s.on("pointerover", () => {
        const d = dragSessions.get(app);
        if (d?.dragging || d?.snapping) return;
        if (!isSel) s.y = restY - 6;
      });
      s.on("pointerout", () => {
        const d = dragSessions.get(app);
        if (d?.dragging) return;
        s.y = isSel ? restY - h * 0.28 : restY;
      });
      attachTilePointer(app, mem, dragLayer, s, t, i, isSel ? y - h * 0.28 : restY, g, playable, sc.onTile);
    }
    if (i === "drawn" && justDrew) tweenIn(app, mem, s, { dx: w * 1.2, dy: -h * 0.3 }, sc.animMs(200));
    x += w;
  };
  let offset = 0;
  rows.forEach((row, k) => {
    const last = k === rows.length - 1;
    const rowW = (row.length + (last && drawn !== null ? 1.4 : 0)) * w
      + (last ? meldCount * w * 0.72 + p.melds.length * w * 0.3 : 0);
    x = Math.max(8, (g.W - rowW) / 2);
    y = g.H - h - 18 - (rows.length - 1 - k) * (h + 6);
    // soft shadow under the row
    stage.addChild(new Graphics().roundRect(x - 10, y + h - 6, rowW + 20, 16, 8)
      .fill({ color: COLORS.shadow, alpha: 0.35 }));
    row.forEach((t, j) => place(t, offset + j));
    offset += row.length;
    if (!last) return;
    if (drawn !== null) {
      x += w * 0.4;
      place(drawn, "drawn");
    }
    x += w * 0.5;
    drawMelds(stage, tex, p.melds, x, y + h * 0.28, w * 0.72, sc.selected);
  });
}

/** A fixed view to render instead of the live game store (replays). */
export interface StaticTable {
  view: GameView;
  names: string[];
}

export function TableCanvas({ fixed }: { fixed?: StaticTable } = {}) {
  const host = useRef<HTMLDivElement>(null);
  const fixedRef = useRef<StaticTable | undefined>(fixed);
  fixedRef.current = fixed;
  const appRef = useRef<Application | null>(null);
  const texRef = useRef<Textures | null>(null);
  const fontRef = useRef<string>("serif");
  const view = useGame((s) => s.view);
  const selected = useGame((s) => s.selected);
  const legal = useGame((s) => s.legal);
  const locale = useLocale((s) => s.locale);
  const back = useAccount((s) => s.profile?.equipped.tile_back);
  const speedPreset = useBotSpeed((s) => s.preset);

  useEffect(() => {
    let disposed = false;
    const app = new Application();
    (async () => {
      const font = await ensureTileFont();
      fontRef.current = font;
      await app.init({
        resizeTo: host.current!,
        backgroundAlpha: 0,
        antialias: true,
        resolution: window.devicePixelRatio || 1,
        autoDensity: true,
      });
      if (disposed) {
        app.destroy(true);
        return;
      }
      host.current!.appendChild(app.canvas);
      texRef.current = buildTextures(font);
      appRef.current = app;
      redrawHooks.set(app, () => redraw());
      app.renderer.on("resize", () => redraw());
      redraw();
    })();
    return () => {
      disposed = true;
      if (appRef.current) {
        redrawHooks.delete(appRef.current);
        dragSessions.delete(appRef.current);
        poolFor(appRef.current).destroy();
        appRef.current.destroy(true, { children: true });
        appRef.current = null;
      }
    };
  }, []);

  const redraw = () => {
    const app = appRef.current;
    let tex = texRef.current;
    if (app && tex && tex.back !== tileBack()) {
      tex = texRef.current = buildTextures(fontRef.current); // a new tile back was equipped
    }
    const st = useGame.getState();
    const f = fixedRef.current;
    if (app && tex && f) {
      render(app, tex, {
        view: f.view, selected: null, discardable: new Set(), onTile: () => undefined,
        animMs: useBotSpeed.getState().animMs,
      });
      return;
    }
    if (!app || !tex || !st.view) return;
    const discardable = new Set<number>(
      st.legal.filter((a) => a.action_type === "DISCARD" || a.action_type === "TING")
        .map((a) => a.tile as number),
    );
    render(app, tex, {
      view: st.view,
      selected: st.selected,
      discardable,
      animMs: useBotSpeed.getState().animMs,
      onTile: (tile) => {
        const cur = useGame.getState();
        if (cur.selected === tile) {
          const ting = cur.legal.find((a) => a.action_type === "TING" && a.tile === tile);
          const plain = cur.legal.find((a) => a.action_type === "DISCARD" && a.tile === tile);
          // a second tap discards; declaring ready is an explicit button
          if (plain) cur.act(plain);
          else if (ting) cur.act(ting);
        } else {
          cur.select(tile);
        }
      },
    });
  };

  useEffect(() => {
    redraw();
  }, [view, selected, legal, fixed, locale, back, speedPreset]);

  return <div ref={host} className="absolute inset-0" aria-label="牌桌" role="img" />;
}
