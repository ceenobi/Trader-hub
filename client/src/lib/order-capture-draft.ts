/**
 * Remembers what a trader typed in the order sheet, so closing it (or a
 * reload) does not lose the message.
 *
 * Device-local and scoped by user id, like the other offline stores: a shared
 * phone never restores one trader's text for another. Entries expire after 30
 * days. This is deliberately NOT the durable offline-parse queue - nothing is
 * parsed automatically; the trader reopens the sheet and presses "Read order".
 */
const STORAGE_KEY = "ownashop.order-capture.v1";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

type SavedInput = { userId: string; text: string; updatedAt: string };

const read = (): SavedInput | null => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const entry = parsed as Partial<SavedInput>;
    if (
      typeof entry.userId !== "string" ||
      typeof entry.text !== "string" ||
      typeof entry.updatedAt !== "string"
    ) {
      return null;
    }
    if (Date.now() - new Date(entry.updatedAt).getTime() > MAX_AGE_MS) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return { userId: entry.userId, text: entry.text, updatedAt: entry.updatedAt };
  } catch {
    return null;
  }
};

/** What this user last typed, or "" for another user, expired, or unreadable data. */
export const loadOrderCaptureText = (userId: string | undefined): string => {
  if (!userId) return "";
  const saved = read();
  return saved && saved.userId === userId ? saved.text : "";
};

export const saveOrderCaptureText = (
  userId: string | undefined,
  text: string,
): void => {
  if (!userId) return;
  try {
    if (!text.trim()) {
      localStorage.removeItem(STORAGE_KEY);
      return;
    }
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        userId,
        text,
        updatedAt: new Date().toISOString(),
      } satisfies SavedInput),
    );
  } catch {
    // Full or blocked storage: the text still works for this visit.
  }
};

/** Sign-out / account switch. */
export const clearOrderCaptureText = (): void => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
};
