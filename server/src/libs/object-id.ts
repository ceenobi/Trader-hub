import { Types } from "mongoose";

/**
 * The ids to match when filtering an auth collection by user or organization.
 *
 * Better Auth's adapter writes `userId` and `organizationId` as ObjectIds, but a
 * few paths (organizations created through a session, and older records) store
 * them as strings. `authDb` is the raw driver, so it does **no** casting: a
 * filter built from a string silently matches nothing at all. That once made
 * `DELETE /v1/auth/account` reject every password, because the credential
 * lookup used a string `userId` against an ObjectId field.
 *
 * Always use this helper for raw-driver queries against `account`, `session`,
 * `member` and `organization`. Mongoose models cast for you and do not need it.
 */
export const idVariants = (id: string): Array<string | Types.ObjectId> =>
  Types.ObjectId.isValid(id) ? [id, new Types.ObjectId(id)] : [id];
