"use client";

import { useEffect } from "react";
import { ResultDock } from "@/components/HUD/ResultDock";
import { ResultOverlay } from "@/components/HUD/ResultOverlay";
import type { WinPayload } from "@/lib/protocol";
import { useAccount } from "@/store/accountStore";
import { useGame } from "@/store/gameStore";

const NAMES = ["麥醬玩家", "電腦二號", "電腦三號", "電腦四號"];
const WIN: WinPayload = {
  kind: "HU", winner: 0, loser: null, self_draw: true, win_tile: 22, flower_win: null,
  hand: [9, 10, 11, 12, 13, 14, 15, 16, 17, 9, 10, 11, 13, 13, 13, 22, 22].map((t) => (t < 18 ? t : 22)),
  melds: [], flowers: [34],
  tai_breakdown: [
    { id: "T24", name: "清一色", tai: 8 }, { id: "T04", name: "自摸", tai: 1 },
    { id: "T05", name: "門清", tai: 1 }, { id: "T03", name: "宣告聽牌", tai: 1 },
  ],
  dealer_tai: 1, tai_by_payer: { "1": 11, "2": 11, "3": 12 }, payments: [1900, -650, -650, -600],
};

/** Preview of the end-of-hand sequence (docs design §11); `?draw` shows an exhaustive draw. */
export default function ResultPreview() {
  useEffect(() => {
    const draw = new URLSearchParams(window.location.search).has("draw");
    useGame.setState({
      seat: 0, gameEnd: null, nextHandAt: Date.now() + 8000, nextHandSpanSec: 30,
      resultOverlayOpen: false,
      room: {
        room_id: "dev", code: "DEV000", type: "PRIVATE", status: "ROUND_END", host_id: null,
        seats: [{ seat: 0, name: "我", is_bot: false, bot_level: null, connected: true, taken_over: false, user_id: null },
          { seat: 1, name: "bot", is_bot: true, bot_level: 1, connected: true, taken_over: false, user_id: null },
          { seat: 2, name: "bot", is_bot: true, bot_level: 2, connected: true, taken_over: false, user_id: null },
          { seat: 3, name: "bot", is_bot: true, bot_level: 3, connected: true, taken_over: false, user_id: null }],
        scenario: null, fill_in: null,
        config: { time_limit: null, rounds: 1, base_points: 100, tai_points: 50, tai_cap: null, bot_levels: [null, 1, 2, 3], bot_delay: 0.6 },
        match: null,
      },
      ...(draw
        ? { win: null, drawn: true, drawInfo: { tenpai: [true, false, true, false], declared: [true, false, false, false] } }
        : { win: WIN, drawn: false, drawInfo: null }),
    });
    const profile = useAccount.getState().profile;
    useAccount.setState({ lastXp: 58, xpBefore: profile ? { level: profile.level, xp: 20, xp_next: profile.xp_next } : null });
  }, []);
  return (
    <main className="relative flex h-dvh flex-col justify-end bg-felt p-6">
      <div className="mb-24 flex justify-center">
        <ResultDock />
      </div>
      <ResultOverlay names={NAMES} />
    </main>
  );
}
