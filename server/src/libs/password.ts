import bcrypt from "bcrypt";

/**
 * Work factor for password hashes. OWASP recommends bcrypt cost >= 10 and
 * ideally 12; 12 is a good balance for a Node API in 2026.
 *
 * Raising this only affects new hashes. Existing users are transparently
 * re-hashed on their next successful login (see `passwordNeedsRehash`).
 */
export const PASSWORD_SALT_ROUNDS = 12;

export const hashPassword = (password: string): Promise<string> =>
  bcrypt.hash(password, PASSWORD_SALT_ROUNDS);

export const verifyPassword = (
  password: string,
  hash: string,
): Promise<boolean> => bcrypt.compare(password, hash);

/** True when a stored hash was created with fewer rounds than we now use. */
export const passwordNeedsRehash = (hash: string): boolean => {
  try {
    return bcrypt.getRounds(hash) < PASSWORD_SALT_ROUNDS;
  } catch {
    // A malformed hash must never crash login; let compare() reject it instead.
    return false;
  }
};

/**
 * A valid bcrypt hash used only to keep login timing similar when the account
 * does not exist. Without it, an attacker can distinguish "no such user"
 * (no bcrypt work) from "wrong password" (one bcrypt comparison).
 */
export const DUMMY_PASSWORD_HASH =
  "$2b$12$pE6wyuenzWBm/p8M0J.Y8.IwQYPnySXezJcuFy0qfkjm7s55F4nsO";
