/**
 * Ownashop treats email addresses as case-insensitive identifiers: accounts
 * are stored, looked up, and invited with a trimmed lowercase address.
 */
export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase();

export type StoredEmailUser = { id: string; email: string };

export type EmailNormalizationPlan = {
  updates: Array<{ id: string; from: string; to: string }>;
  conflicts: Array<{
    id: string;
    from: string;
    to: string;
    existingId: string;
  }>;
  unchanged: number;
};

/**
 * Plans the backfill for legacy `user` rows that predate lowercase storage.
 * If two rows normalize to the same address (for example `Ada@x.com` and
 * `ada@x.com`), the row that already has the lowercase address keeps it and
 * the other is reported as a conflict for manual resolution instead of being
 * overwritten or merged silently.
 */
export const planEmailNormalization = (
  users: StoredEmailUser[],
): EmailNormalizationPlan => {
  const updates: EmailNormalizationPlan["updates"] = [];
  const conflicts: EmailNormalizationPlan["conflicts"] = [];
  const owners = new Map<string, string>();
  let unchanged = 0;

  for (const user of users) {
    const normalized = normalizeEmail(user.email);
    if (normalized === user.email) {
      unchanged += 1;
      if (!owners.has(normalized)) owners.set(normalized, user.id);
    }
  }

  for (const user of users) {
    const normalized = normalizeEmail(user.email);
    if (normalized === user.email) continue;

    const existingId = owners.get(normalized);
    if (existingId && existingId !== user.id) {
      conflicts.push({
        id: user.id,
        from: user.email,
        to: normalized,
        existingId,
      });
      continue;
    }

    owners.set(normalized, user.id);
    updates.push({ id: user.id, from: user.email, to: normalized });
  }

  return { updates, conflicts, unchanged };
};
