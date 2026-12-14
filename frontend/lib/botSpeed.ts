import { create } from "zustand";

export type BotSpeedPreset = "slow" | "normal" | "fast" | "instant";

export const DEFAULT_BOT_DELAY = 0.6;

const STORAGE_KEY = "maijong.botSpeed";

/** Preset delays (seconds) and animation scale relative to Normal. */
export const BOT_SPEED_PRESETS: Record<
  BotSpeedPreset,
  { delay: number; animScale: number; labelKey: string }
> = {
  slow: { delay: 1.2, animScale: 1.35, labelKey: "慢" },
  normal: { delay: DEFAULT_BOT_DELAY, animScale: 1, labelKey: "標準" },
  fast: { delay: 0.25, animScale: 0.55, labelKey: "快" },
  instant: { delay: 0, animScale: 0.28, labelKey: "即時" },
};

const ORDER: BotSpeedPreset[] = ["slow", "normal", "fast", "instant"];

function presetForDelay(delay: number): BotSpeedPreset {
  let best: BotSpeedPreset = "normal";
  let d = Infinity;
  for (const id of ORDER) {
    const gap = Math.abs(BOT_SPEED_PRESETS[id].delay - delay);
    if (gap < d) {
      d = gap;
      best = id;
    }
  }
  return best;
}

function readStored(): BotSpeedPreset {
  if (typeof window === "undefined") return "normal";
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw && raw in BOT_SPEED_PRESETS) return raw as BotSpeedPreset;
    const legacy = localStorage.getItem(`${STORAGE_KEY}.delay`);
    if (legacy !== null) return presetForDelay(Number(legacy));
  } catch {
    /* private mode */
  }
  return "normal";
}

function persist(preset: BotSpeedPreset) {
  try {
    localStorage.setItem(STORAGE_KEY, preset);
  } catch {
    /* ignore */
  }
}

interface BotSpeedState {
  preset: BotSpeedPreset;
  hydrated: boolean;
  hydrate: () => void;
  setPreset: (preset: BotSpeedPreset, sender?: ((msg: object) => void) | null) => void;
  applyServerDelay: (delay: number) => void;
  animMs: (baseMs: number) => number;
  stampMs: () => number;
}

export const useBotSpeed = create<BotSpeedState>((set, get) => ({
  preset: "normal",
  hydrated: false,
  hydrate: () => {
    if (get().hydrated) return;
    const preset = readStored();
    set({ preset, hydrated: true });
  },
  setPreset: (preset, sender) => {
    persist(preset);
    set({ preset, hydrated: true });
    sender?.({
      type: "SET_BOT_SPEED",
      payload: { bot_delay: BOT_SPEED_PRESETS[preset].delay },
    });
  },
  applyServerDelay: (delay) => {
    const preset = presetForDelay(delay);
    persist(preset);
    set({ preset, hydrated: true });
  },
  animMs: (baseMs) => {
    const scale = BOT_SPEED_PRESETS[get().preset].animScale;
    return Math.max(48, Math.round(baseMs * scale));
  },
  stampMs: () => get().animMs(1400),
}));

export function syncBotSpeedToServer(sender: ((msg: object) => void) | null) {
  if (!sender) return;
  useBotSpeed.getState().hydrate();
  const { preset } = useBotSpeed.getState();
  sender({
    type: "SET_BOT_SPEED",
    payload: { bot_delay: BOT_SPEED_PRESETS[preset].delay },
  });
}