"use client";

import { GameButton } from "@/components/Game/GameButton";
import { TileImage } from "@/components/Hand/TileImage";
import { describeAction } from "@/lib/actions";
import { type HandReview, games } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { postGameReviewEnabled, setPostGameReviewEnabled, subscribePostGameReview } from "@/lib/reviewSettings";
import { ReviewMiniBoard } from "@/components/HUD/ReviewMiniBoard";
import { ChevronLeft, ChevronRight, ClipboardList } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

const ATTRIBUTION: Record<HandReview["loss_attribution"], string> = {
  neutral: "這手得分持平或贏分，重點在累積好習慣。",
  mostly_decisions: "這手輸分多半來自幾個可以改進的選擇。",
  mostly_luck: "這手輸分多半是牌運或對手自摸，你的抉擇整體還算合理。",
  mixed: "輸分來自牌運與抉擇各占一部分。",
};

function verdictClass(v: string, costly: boolean) {
  if (v === "best") return "text-jade";
  if (v === "good") return "text-mist";
  return costly ? "text-zhong" : "text-amber";
}

export function ReviewToggle({ className = "" }: { className?: string }) {
  const t = useT();
  const [on, setOn] = useState(true);
  useEffect(() => {
    setOn(postGameReviewEnabled());
    return subscribePostGameReview(() => setOn(postGameReviewEnabled()));
  }, []);
  return (
    <label className={`flex cursor-pointer items-center gap-2 text-sm text-mist ${className}`}>
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          const next = e.target.checked;
          setOn(next);
          setPostGameReviewEnabled(next);
        }}
      />
      {t("賽後覆盤")}
    </label>
  );
}

export function PostGameReview({
  gameId,
  seat,
  onJumpFrame,
  showToggle = false,
  compact = false,
}: {
  gameId: string;
  seat: number;
  onJumpFrame?: (frame: number) => void;
  showToggle?: boolean;
  /** Tighter layout for the result overlay */
  compact?: boolean;
}) {
  const t = useT();
  const [enabled, setEnabled] = useState(true);
  const [review, setReview] = useState<HandReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    setEnabled(postGameReviewEnabled());
    return subscribePostGameReview(() => setEnabled(postGameReviewEnabled()));
  }, []);

  useEffect(() => {
    if (!enabled || !gameId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    games.review(gameId, seat).then((data) => {
      if (!cancelled) {
        setReview(data);
        setStep(0);
        setLoading(false);
      }
    }).catch(() => {
      if (!cancelled) {
        setError(t("無法載入覆盤。"));
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [enabled, gameId, seat, t]);

  const cur = review?.steps[step];
  const last = (review?.steps.length ?? 1) - 1;

  const costlyOnly = useMemo(
    () => review?.steps.filter((s) => s.costly || s.verdict === "worse") ?? [],
    [review],
  );

  useEffect(() => {
    if (cur && onJumpFrame) onJumpFrame(cur.frame_index);
  }, [cur, onJumpFrame]);

  if (!enabled) {
    if (!showToggle) return null;
    return (
      <section className="mt-4 rounded-xl border border-felt-line bg-black/20 p-4 text-sm">
        <ReviewToggle />
        <p className="mt-2 text-mist">{t("開啟後，每手結束會顯示覆盤。")}</p>
      </section>
    );
  }

  return (
    <section aria-label={t("賽後覆盤")}
      className="mt-4 rounded-xl border border-felt-line bg-black/25 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-display text-xl">
          <ClipboardList size={20} strokeWidth={2.2} aria-hidden="true" />
          {t("賽後覆盤")}
        </h3>
        {showToggle && <ReviewToggle />}
      </div>
      {loading && <p className="mt-3 text-mist">{t("分析這手的決策…")}</p>}
      {error && <p className="mt-3 text-zhong" role="alert">{error}</p>}
      {review && !loading && (
        <>
          <div className="mt-3 flex flex-wrap gap-4 text-mist">
            <span>{t("準確度 {n}%", { n: review.accuracy })}</span>
            <span>{t("決策 {n} 次", { n: review.decisions })}</span>
            <span>{t("失誤 {n} 次", { n: review.mistake_count })}</span>
            {review.point_delta !== 0 && (
              <span className={review.point_delta > 0 ? "text-jade" : "text-zhong"}>
                {review.point_delta > 0 ? `+${review.point_delta}` : review.point_delta}
              </span>
            )}
          </div>
          <p className="mt-2 leading-relaxed text-ivory">{t(ATTRIBUTION[review.loss_attribution])}</p>
          {review.biggest_mistakes.length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-felt-line pt-3 text-mist">
              <li className="text-xs uppercase tracking-wide">{t("最大失誤")}</li>
              {review.biggest_mistakes.map((m) => (
                <li key={m.frame_index} className="text-ivory">{m.reason}</li>
              ))}
            </ul>
          )}
          {review.steps.length === 0 ? (
            <p className="mt-3 text-mist">{t("這手沒有需要覆盤的選擇。")}</p>
          ) : (
            <div className="mt-4 border-t border-felt-line pt-4">
              <p className="text-mist">
                {t("決策 {i} / {n}", { i: step + 1, n: review.steps.length })}
                {cur?.costly && <span className="ml-2 text-zhong">{t("重大失誤")}</span>}
              </p>
              {cur && <StepDetail cur={cur} t={t} youSeat={seat} compact={compact} />}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <GameButton variant="ghost" size="sm" disabled={step <= 0}
                  onClick={() => setStep((s) => Math.max(0, s - 1))} aria-label={t("上一步")}>
                  <ChevronLeft size={18} aria-hidden="true" />
                </GameButton>
                <GameButton variant="ghost" size="sm" disabled={step >= last}
                  onClick={() => setStep((s) => Math.min(last, s + 1))} aria-label={t("下一步")}>
                  <ChevronRight size={18} aria-hidden="true" />
                </GameButton>
                {costlyOnly.length > 0 && (
                  <button type="button" className="text-cyan underline"
                    onClick={() => {
                      const idx = review.steps.findIndex((s) => s.frame_index === costlyOnly[0]?.frame_index);
                      if (idx >= 0) setStep(idx);
                    }}>
                    {t("跳到第一個失誤")}
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function StepDetail({
  cur, t, youSeat, compact,
}: {
  cur: HandReview["steps"][number];
  t: ReturnType<typeof useT>;
  youSeat: number;
  compact: boolean;
}) {
  return (
    <div className="mt-3 space-y-3">
      {cur.position && <ReviewMiniBoard pos={cur.position} youSeat={youSeat} />}
      <p className={`font-bold ${verdictClass(cur.verdict, cur.costly)}`}>
        {cur.kind === "discard" ? t("打牌") : t("吃碰槓胡")}
        {cur.rank !== null && cur.rank > 1 && (
          <span className="ml-2 text-sm font-normal text-mist">
            {t("排名 {n}", { n: cur.rank })}
          </span>
        )}
      </p>
      <ActionCompare label={t("你的選擇")} action={cur.chosen} accent="border-zhong/60" />
      <ActionCompare label={t("高手建議")} action={cur.suggested} accent="border-jade/60" />
      <p className="leading-relaxed">{cur.reason}</p>
      {cur.candidates && cur.candidates.length > 0 && !compact && (
        <ol className="space-y-1 text-mist">
          {cur.candidates.slice(0, 4).map((c, i) => (
            <li key={c.tile} className="flex items-center gap-2">
              <TileImage id={c.tile} width={22} />
              <span className={i === 0 ? "text-ivory" : ""}>{c.name}</span>
              <span className="tabular text-xs">{c.uke_count}{t("張")}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ActionCompare({
  label, action, accent,
}: {
  label: string;
  action: { action_type: string; tile: number | null };
  accent: string;
}) {
  return (
    <div className={`flex items-center gap-3 rounded-lg border bg-black/20 px-3 py-2 ${accent}`}>
      <span className="text-mist">{label}</span>
      {action.tile !== null && <TileImage id={action.tile} width={28} />}
      <span className="font-bold">{describeAction(action)}</span>
    </div>
  );
}