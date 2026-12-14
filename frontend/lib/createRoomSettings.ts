import type { BotSpeedPreset } from "@/lib/botSpeed";
import { BOT_SPEED_PRESETS } from "@/lib/botSpeed";

export const CREATE_ROOM_SETTINGS_KEY = "maijong.createRoomSettings";

const TIME_LIMIT_OPTIONS = new Set([15, 30, 60]);
const ROUND_OPTIONS = new Set([1, 2, 3, 4]);

/** Lobby「開一桌」form values (extensible for future fields). */
export interface CreateRoomSettings {
  time_limit: number | null;
  rounds: number;
  bot_levels: (number | null)[];
  base_points?: number;
  tai_points?: number;
  tai_cap?: number | null;
  tutor?: boolean;
  bot_speed?: BotSpeedPreset;
}

export const DEFAULT_CREATE_ROOM_SETTINGS: CreateRoomSettings = {
  time_limit: 30,
  rounds: 1,
  bot_levels: [null, 3, 3, 3],
};

function isBotLevel(v: unknown): v is number | null {
  return v === null || (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5);
}

function parseBotLevels(raw: unknown): (number | null)[] | undefined {
  if (!Array.isArray(raw) || raw.length !== 4 || !raw.every(isBotLevel)) return undefined;
  return [null, raw[1], raw[2], raw[3]];
}

function parseBotSpeed(raw: unknown): BotSpeedPreset | undefined {
  return typeof raw === "string" && raw in BOT_SPEED_PRESETS ? (raw as BotSpeedPreset) : undefined;
}

/** Merge stored JSON over defaults; drop unknown or invalid fields. */
export function mergeCreateRoomSettings(
  defaults: CreateRoomSettings,
  stored: unknown,
): CreateRoomSettings {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
    return { ...defaults, bot_levels: [...defaults.bot_levels] };
  }
  const src = stored as Record<string, unknown>;
  const out: CreateRoomSettings = {
    ...defaults,
    bot_levels: [...defaults.bot_levels],
  };

  if (src.time_limit === null) {
    out.time_limit = null;
  } else if (typeof src.time_limit === "number" && TIME_LIMIT_OPTIONS.has(src.time_limit)) {
    out.time_limit = src.time_limit;
  }

  if (typeof src.rounds === "number" && ROUND_OPTIONS.has(src.rounds)) {
    out.rounds = src.rounds;
  }

  const levels = parseBotLevels(src.bot_levels);
  if (levels) out.bot_levels = levels;

  if (typeof src.base_points === "number" && Number.isInteger(src.base_points) && src.base_points >= 0) {
    out.base_points = src.base_points;
  }
  if (typeof src.tai_points === "number" && Number.isInteger(src.tai_points) && src.tai_points >= 0) {
    out.tai_points = src.tai_points;
  }
  if (src.tai_cap === null) {
    out.tai_cap = null;
  } else if (typeof src.tai_cap === "number" && Number.isInteger(src.tai_cap) && src.tai_cap >= 1) {
    out.tai_cap = src.tai_cap;
  }
  if (typeof src.tutor === "boolean") {
    out.tutor = src.tutor;
  }

  const speed = parseBotSpeed(src.bot_speed);
  if (speed) out.bot_speed = speed;

  return out;
}

export function loadCreateRoomSettings(): CreateRoomSettings {
  if (typeof window === "undefined") {
    return { ...DEFAULT_CREATE_ROOM_SETTINGS, bot_levels: [...DEFAULT_CREATE_ROOM_SETTINGS.bot_levels] };
  }
  try {
    const raw = localStorage.getItem(CREATE_ROOM_SETTINGS_KEY);
    if (!raw) {
      return { ...DEFAULT_CREATE_ROOM_SETTINGS, bot_levels: [...DEFAULT_CREATE_ROOM_SETTINGS.bot_levels] };
    }
    return mergeCreateRoomSettings(DEFAULT_CREATE_ROOM_SETTINGS, JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_CREATE_ROOM_SETTINGS, bot_levels: [...DEFAULT_CREATE_ROOM_SETTINGS.bot_levels] };
  }
}

export function saveCreateRoomSettings(settings: CreateRoomSettings): void {
  try {
    localStorage.setItem(CREATE_ROOM_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* private mode */
  }
}

export function clearCreateRoomSettings(): void {
  try {
    localStorage.removeItem(CREATE_ROOM_SETTINGS_KEY);
  } catch {
    /* ignore */
  }
}