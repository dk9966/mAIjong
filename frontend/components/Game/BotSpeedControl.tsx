"use client";

import { useEffect } from "react";
import { BOT_SPEED_PRESETS, type BotSpeedPreset, useBotSpeed } from "@/lib/botSpeed";
import { useT } from "@/lib/i18n";
import { useGame } from "@/store/gameStore";

const ORDER: BotSpeedPreset[] = ["slow", "normal", "fast", "instant"];

export function BotSpeedControl({ className = "" }: { className?: string }) {
  const t = useT();
  const preset = useBotSpeed((s) => s.preset);
  const hydrate = useBotSpeed((s) => s.hydrate);
  const setPreset = useBotSpeed((s) => s.setPreset);
  const sender = useGame((s) => s.sender);
  const inGame = useGame((s) => s.room?.status === "IN_GAME" || s.view !== null);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  if (!inGame) return null;

  return (
    <div
      role="group"
      className={`flex items-center gap-1 rounded-full bg-black/25 px-1 py-0.5 ${className}`}
      aria-label={t("機器人速度")}>
      <span className="hidden px-1 text-xs text-mist sm:inline">{t("機器人速度")}</span>
      {ORDER.map((id) => {
        const on = preset === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            onClick={() => setPreset(id, sender)}
            className={`rounded-full px-2 py-1 text-xs font-bold tabular transition-colors ${
              on ? "bg-gold/90 text-felt-deep" : "text-ivory hover:bg-white/10"
            }`}>
            {t(BOT_SPEED_PRESETS[id].labelKey)}
          </button>
        );
      })}
    </div>
  );
}