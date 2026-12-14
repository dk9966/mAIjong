const KEY = "maijong.postGameReview";

type Listener = () => void;
const listeners = new Set<Listener>();

export function postGameReviewEnabled(): boolean {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return true;
    return raw !== "0";
  } catch {
    return true;
  }
}

export function setPostGameReviewEnabled(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((fn) => fn());
}

export function subscribePostGameReview(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}