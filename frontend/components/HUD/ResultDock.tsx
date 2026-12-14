"use client";

import { GameButton } from "@/components/Game/GameButton";
import { useNextHandCountdown, useSoloHumanPacing } from "@/components/HUD/useNextHandCountdown";
import { useT } from "@/lib/i18n";
import { useGame } from "@/store/gameStore";

/** Floating controls while the result overlay is dismissed (between hands). */
export function ResultDock() {
  const t = useT();
  const win = useGame((s) => s.win);
  const drawn = useGame((s) => s.drawn);
  const gameEnd = useGame((s) => s.gameEnd);
  const overlayOpen = useGame((s) => s.resultOverlayOpen);
  const showResult = useGame((s) => s.showResultOverlay);
  const pause = useGame((s) => s.pauseNextHand);
  const resume = useGame((s) => s.resumeNextHand);
  const startNow = useGame((s) => s.startNextHandNow);
  const { displayN, pct, paused, active } = useNextHandCountdown();
  const soloPacing = useSoloHumanPacing();

  const handResolved = win !== null || drawn || gameEnd !== null;
  if (!handResolved || overlayOpen) return null;

  const betweenHands = !gameEnd;

  return (
    <div
      className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-full border border-white/15 bg-felt-deep/92 px-3 py-2 text-sm shadow-lg backdrop-blur-md sm:gap-3 sm:px-4"
      role="toolbar"
      aria-label={t("本手結算")}
    >
      <GameButton variant="primary" size="sm" onClick={showResult}>
        {t("查看結算")}
      </GameButton>
      {betweenHands && active && displayN !== null && (
        <span className="flex min-w-[5.5rem] flex-col gap-0.5 text-mist">
          <span className="tabular text-xs font-bold text-ivory">
            {paused ? t("已暫停 {n}s", { n: displayN }) : t("倒數 {n}s", { n: displayN })}
          </span>
          <span className="block h-1 w-full overflow-hidden rounded-full bg-black/40" aria-hidden="true">
            <span className="block h-full rounded-full bg-gradient-to-r from-gold to-amber"
              style={{ width: `${pct}%`, transition: "none" }} />
          </span>
        </span>
      )}
      {betweenHands && soloPacing && (
        <>
          {paused ? (
            <GameButton variant="blue" size="sm" onClick={resume}>{t("繼續")}</GameButton>
          ) : (
            <GameButton variant="blue" size="sm" onClick={pause}>{t("暫停倒數")}</GameButton>
          )}
          <GameButton variant="ghost" size="sm" onClick={startNow}>{t("下一手")}</GameButton>
        </>
      )}
    </div>
  );
}