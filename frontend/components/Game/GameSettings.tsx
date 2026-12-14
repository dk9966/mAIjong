"use client";

import { useEffect, useRef, useState } from "react";
import { Settings } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useGamePrefs } from "@/lib/gamePrefs";

export function GameSettings({ className = "" }: { className?: string }) {
  const t = useT();
  const showOpponentTenpai = useGamePrefs((s) => s.showOpponentTenpai);
  const setShowOpponentTenpai = useGamePrefs((s) => s.setShowOpponentTenpai);
  const load = useGamePrefs((s) => s.load);
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div ref={panelRef} className={`relative ${className}`}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        aria-label={t("遊戲設定")}
        className="flex size-9 items-center justify-center rounded-lg border border-white/10 text-mist hover:bg-white/10 hover:text-ivory">
        <Settings size={20} strokeWidth={2.2} aria-hidden="true" />
      </button>
      {open && (
        <div className="animate-pop-in absolute top-full right-0 z-50 mt-2 w-64 rounded-xl border border-felt-line bg-felt-deep/98 p-3 text-sm shadow-xl">
          <p className="mb-2 font-bold text-ivory">{t("遊戲設定")}</p>
          <label className="flex cursor-pointer items-start gap-2 py-1">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={showOpponentTenpai}
              onChange={(e) => setShowOpponentTenpai(e.target.checked)}
            />
            <span>
              <span className="font-bold text-ivory">{t("顯示對手聽牌")}</span>
              <span className="mt-0.5 block text-xs text-mist">{t("在牌桌上顯示對手聽牌標記（預設開啟）")}</span>
            </span>
          </label>
        </div>
      )}
    </div>
  );
}
