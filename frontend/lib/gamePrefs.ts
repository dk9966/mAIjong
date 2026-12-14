import { create } from "zustand";

const OPP_TENPAI_KEY = "maijong.showOpponentTenpai";

interface GamePrefsState {
  showOpponentTenpai: boolean;
  setShowOpponentTenpai: (on: boolean) => void;
  load: () => void;
}

export const useGamePrefs = create<GamePrefsState>((set) => ({
  showOpponentTenpai: true,
  setShowOpponentTenpai: (on) => {
    try {
      localStorage.setItem(OPP_TENPAI_KEY, on ? "1" : "0");
    } catch {
      /* private mode */
    }
    set({ showOpponentTenpai: on });
  },
  load: () => {
    try {
      const raw = localStorage.getItem(OPP_TENPAI_KEY);
      set({ showOpponentTenpai: raw !== "0" });
    } catch {
      /* ignore */
    }
  },
}));