import { Application, Container, Graphics, Sprite, Texture } from "pixi.js";
import type { TableLayout } from "@/lib/tableLayout";
import { playAreaRect, tileOverPlayFraction } from "@/lib/tableLayout";

const DRAG_THRESHOLD = 10;
const LIFT_Y = 14;
const DRAG_SCALE = 1.06;

const COLORS = {
  cyan: 0x38d0ff,
  gold: 0xffcc3d,
  shadow: 0x050619,
};

export interface HandDragHooks {
  getLayout: () => TableLayout;
  getDiscardable: () => Set<number>;
  onTileTap: (tile: number) => void;
  onDiscard: (tile: number) => void;
  isInteractive: () => boolean;
  requestRedraw: () => void;
}

interface PendingPointer {
  tile: number;
  source: Sprite;
  restX: number;
  restY: number;
  w: number;
  h: number;
  grabDx: number;
  grabDy: number;
  startGx: number;
  startGy: number;
}

/** Drag-from-hand discard: follows pointer, threshold overlap on the play square, snap-back on cancel. */
export class HandDragController {
  private active = false;
  private pending: PendingPointer | null = null;
  private ghost: Sprite | null = null;
  private shadow: Graphics | null = null;
  private highlight: Graphics | null = null;
  private overDiscard = false;
  private listenersBound = false;
  redrawLocked = false;

  constructor(
    private readonly app: Application,
    private readonly dragLayer: Container,
    private readonly hooks: HandDragHooks,
    private readonly makeSprite: (texture: Texture, w: number) => Sprite,
  ) {}

  attachTile(sprite: Sprite, tile: number, restX: number, restY: number, w: number, h: number) {
    sprite.on("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (!this.hooks.isInteractive() || !this.hooks.getDiscardable().has(tile)) return;
      if (this.pending || this.active) return;
      const local = sprite.parent?.toLocal(e.global) ?? e.getLocalPosition(sprite.parent!);
      this.pending = {
        tile,
        source: sprite,
        restX,
        restY,
        w,
        h,
        grabDx: local.x - restX,
        grabDy: local.y - restY,
        startGx: e.global.x,
        startGy: e.global.y,
      };
      this.bindGlobal();
      e.stopPropagation();
    });
  }

  private bindGlobal() {
    if (this.listenersBound) return;
    this.listenersBound = true;
    const stage = this.app.stage;
    stage.on("globalpointermove", this.onMove);
    stage.on("globalpointerup", this.onUp);
    stage.on("globalpointerupoutside", this.onUp);
  }

  private unbindGlobal() {
    if (!this.listenersBound) return;
    this.listenersBound = false;
    const stage = this.app.stage;
    stage.off("globalpointermove", this.onMove);
    stage.off("globalpointerup", this.onUp);
    stage.off("globalpointerupoutside", this.onUp);
  }

  private readonly onMove = (e: { global: { x: number; y: number } }) => {
    const p = this.pending;
    if (!p) return;
    if (!this.active) {
      const dx = e.global.x - p.startGx;
      const dy = e.global.y - p.startGy;
      if (dx * dx + dy * dy < DRAG_THRESHOLD * DRAG_THRESHOLD) return;
      this.beginDrag(p);
    }
    this.moveGhost(e);
  };

  private readonly onUp = () => {
    const p = this.pending;
    this.unbindGlobal();
    if (!p) return;
    if (this.active) {
      this.finishDrag(p);
    } else {
      this.hooks.onTileTap(p.tile);
    }
    this.pending = null;
  };

  private beginDrag(p: PendingPointer) {
    this.active = true;
    this.redrawLocked = true;
    p.source.alpha = 0;
    p.source.eventMode = "none";

    const ghost = this.makeSprite(p.source.texture, p.w);
    ghost.x = p.restX;
    ghost.y = p.restY - LIFT_Y;
    ghost.width = p.w * DRAG_SCALE;
    ghost.height = p.h * DRAG_SCALE;
    ghost.eventMode = "none";
    this.ghost = ghost;

    const shadow = new Graphics()
      .ellipse(p.restX + p.w / 2, p.restY + p.h - 4, p.w * 0.42, p.h * 0.1)
      .fill({ color: COLORS.shadow, alpha: 0.45 });
    this.shadow = shadow;

    const highlight = new Graphics();
    highlight.visible = false;
    this.highlight = highlight;

    this.dragLayer.addChild(shadow, highlight, ghost);
    this.moveGhostAt(p.restX + p.grabDx, p.restY + p.grabDy);
  }

  private moveGhost(e: { global: { x: number; y: number } }) {
    const p = this.pending;
    if (!p || !this.ghost) return;
    const local = this.dragLayer.toLocal(e.global);
    this.moveGhostAt(local.x, local.y);
  }

  private moveGhostAt(localX: number, localY: number) {
    const p = this.pending;
    const ghost = this.ghost;
    const shadow = this.shadow;
    const highlight = this.highlight;
    if (!p || !ghost || !shadow || !highlight) return;

    ghost.x = localX - p.grabDx - (ghost.width - p.w) / 2;
    ghost.y = localY - p.grabDy - LIFT_Y - (ghost.height - p.h) / 2;

    shadow.x = 0;
    shadow.y = 0;
    shadow.clear();
    shadow.ellipse(ghost.x + ghost.width / 2, ghost.y + ghost.height - 2, p.w * 0.44, p.h * 0.11)
      .fill({ color: COLORS.shadow, alpha: 0.5 });

    const g = this.hooks.getLayout();
    const fraction = tileOverPlayFraction(
      { x: ghost.x, y: ghost.y, w: ghost.width, h: ghost.height },
      g,
    );
    this.overDiscard = fraction > 0.5;
    const play = playAreaRect(g);
    highlight.clear();
    highlight.roundRect(play.x - 4, play.y - 4, play.w + 8, play.h + 8, 16)
      .stroke({
        width: this.overDiscard ? 4 : 2.5,
        color: this.overDiscard ? COLORS.gold : COLORS.cyan,
        alpha: this.overDiscard ? 0.92 : 0.55,
      });
    highlight.visible = true;
    ghost.alpha = this.overDiscard ? 1 : 0.92;
  }

  private finishDrag(p: PendingPointer) {
    const ghost = this.ghost;
    const canDiscard = this.hooks.getDiscardable().has(p.tile);
    const doDiscard = this.overDiscard && canDiscard && this.hooks.isInteractive();

    if (doDiscard) {
      this.clearDragLayer();
      this.active = false;
      this.redrawLocked = false;
      this.hooks.onDiscard(p.tile);
      this.hooks.requestRedraw();
      return;
    }

    if (!ghost) {
      this.resetAfterDrag();
      return;
    }

    const targetX = p.restX;
    const targetY = p.restY - LIFT_Y;
    const fromX = ghost.x;
    const fromY = ghost.y;
    const w0 = ghost.width;
    const h0 = ghost.height;
    const scale0 = DRAG_SCALE;
    let t = 0;
    const ms = 180;
    const step = (ticker: { deltaMS: number }) => {
      t = Math.min(1, t + ticker.deltaMS / ms);
      const e = 1 - (1 - t) ** 3;
      ghost.x = fromX + (targetX - (w0 - p.w) / 2 - fromX) * e;
      ghost.y = fromY + (targetY - (h0 - p.h) / 2 - fromY) * e;
      const k = scale0 + (1 - scale0) * (1 - e);
      ghost.width = p.w * k;
      ghost.height = p.h * k;
      if (this.shadow) {
        this.shadow.alpha = 0.5 * (1 - e);
      }
      if (this.highlight) this.highlight.alpha = 1 - e;
      if (t >= 1) {
        this.app.ticker.remove(step);
        this.resetAfterDrag();
      }
    };
    this.app.ticker.add(step);
  }

  private resetAfterDrag() {
    this.clearDragLayer();
    this.active = false;
    this.overDiscard = false;
    this.redrawLocked = false;
    this.hooks.requestRedraw();
  }

  private clearDragLayer() {
    this.dragLayer.removeChildren().forEach((ch) => ch.destroy());
    this.ghost = null;
    this.shadow = null;
    this.highlight = null;
  }

  destroy() {
    this.unbindGlobal();
    this.clearDragLayer();
    this.pending = null;
    this.active = false;
    this.redrawLocked = false;
  }
}