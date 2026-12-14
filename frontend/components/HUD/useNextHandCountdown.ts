"use client";

import { useEffect, useState } from "react";
import { useGame } from "@/store/gameStore";

/** Live between-hand countdown (ticks while running; frozen while paused). */
export function useNextHandCountdown() {
  const at = useGame((s) => s.nextHandAt);
  const paused = useGame((s) => s.nextHandPaused);
  const frozen = useGame((s) => s.nextHandRemaining);
  const spanSec = useGame((s) => s.nextHandSpanSec);
  const [, bump] = useState(0);
  useEffect(() => {
    if (paused || at === null) return;
    const id = setInterval(() => bump((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [paused, at]);

  const remainingSec = paused
    ? Math.max(0, frozen ?? 0)
    : at !== null
      ? Math.max(0, (at - Date.now()) / 1000)
      : null;
  const displayN = remainingSec === null ? null : Math.max(0, Math.ceil(remainingSec));
  const total = Math.max(spanSec ?? displayN ?? 1, displayN ?? 1, 1);
  const pct = remainingSec === null ? 0 : Math.min(100, (remainingSec / total) * 100);
  return { remainingSec, displayN, pct, paused, active: remainingSec !== null };
}

export function useSoloHumanPacing(): boolean {
  const room = useGame((s) => s.room);
  const seats = room?.seats ?? [];
  const humans = seats.filter((s) => s && !s.is_bot).length;
  const bots = seats.filter((s) => s && s.is_bot).length;
  return humans === 1 && bots === 3;
}