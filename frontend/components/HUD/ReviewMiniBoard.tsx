"use client";

import { TileImage } from "@/components/Hand/TileImage";
import type { ReviewStepPosition } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { windName } from "@/lib/tiles";

function handRing(tile: number, chosen: number | null, suggested: number | null, draw: number | null): string {
  const parts: string[] = [];
  if (draw === tile) parts.push("ring-1 ring-gold");
  if (chosen !== null && tile === chosen) parts.push("ring-2 ring-zhong");
  else if (suggested !== null && tile === suggested) parts.push("ring-2 ring-jade");
  return parts.join(" ");
}

function HandTiles({ pos, width = 24 }: { pos: ReviewStepPosition; width?: number }) {
  const { highlight_chosen: chosen, highlight_suggested: suggested, last_draw: draw } = pos;
  const meldSize = width - 5;
  return (
    <div className="flex flex-wrap items-end gap-[2px]">
      {pos.hand.map((t, i) => (
        <TileImage key={`${t}-${i}`} id={t} width={width}
          className={`rounded-sm ${handRing(t, chosen, suggested, draw)}`} />
      ))}
      {pos.melds.map((m, mi) => (
        <span key={mi} className="ml-1 flex gap-[1px]">
          {m.tiles.map((t, j) => <TileImage key={j} id={t} width={meldSize} />)}
        </span>
      ))}
      {pos.flowers.map((f, i) => (
        <TileImage key={`f${i}`} id={f} width={meldSize} className="opacity-90" />
      ))}
    </div>
  );
}

function RiverRow({
  label,
  entries,
  seat,
  lastDiscard,
}: {
  label: string;
  entries: ReviewStepPosition["rivers"][number];
  seat: number;
  lastDiscard: ReviewStepPosition["last_discard"];
}) {
  const t = useT();
  if (entries.length === 0) return null;
  const pulse = lastDiscard?.seat === seat ? lastDiscard.tile : null;
  return (
    <div className="flex items-start gap-1.5">
      <span className="w-6 shrink-0 pt-0.5 text-[10px] leading-none text-mist">{label}</span>
      <div className="flex min-w-0 flex-wrap gap-[1px]">
        {entries.map((e, i) => (
          <span key={i} className="relative inline-block">
            <TileImage
              id={e.tile}
              width={17}
              className={`rounded-sm ${e.claimed ? "opacity-40" : ""} ${e.tsumogiri && !e.claimed ? "brightness-90" : ""} ${
                pulse === e.tile && !e.claimed ? "ring-1 ring-gold" : ""}`}
              title={e.claimed ? t("已被吃碰") : e.tsumogiri ? t("摸切") : undefined}
            />
            {e.claimed && (
              <span className="pointer-events-none absolute inset-0 rounded-sm border border-zhong/80" aria-hidden />
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

export function ReviewMiniBoard({ pos, youSeat }: { pos: ReviewStepPosition; youSeat: number }) {
  const t = useT();
  return (
    <div className="review-mini-board space-y-2 rounded-lg bg-felt-deep/60 p-2">
      <p className="text-[10px] text-mist">
        {t("{wind}風・你的手牌", { wind: windName(pos.seat_wind) })}
        {pos.last_draw !== null && <span className="ml-1">{t("摸牌已標金框")}</span>}
      </p>
      <HandTiles pos={pos} />
      <div className="border-t border-felt-line/80 pt-2">
        <p className="text-[10px] text-mist">{t("河")}</p>
        <div className="mt-1 space-y-0.5">
          {pos.rivers.map((entries, seat) => (
            <RiverRow
              key={seat}
              seat={seat}
              label={seat === youSeat ? t("我") : windName(pos.river_seat_winds[seat])}
              entries={entries}
              lastDiscard={pos.last_discard}
            />
          ))}
        </div>
      </div>
    </div>
  );
}