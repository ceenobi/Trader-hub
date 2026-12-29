/**
 * Shared result shape for super-admin support actions (webhook retry, email
 * retry/requeue, subscription repair). Mirrors the Phase 2 control results.
 */
export type AdminSupportResult =
  | { success: true; changed: boolean; message: string }
  | { success: false; status: 400 | 404 | 409 | 500; message: string };
