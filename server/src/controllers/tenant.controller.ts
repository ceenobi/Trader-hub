import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import {
  getTenantSummaryService,
  listTenantMembersService,
  removeTenantMemberService,
  updateTenantMemberRoleService,
} from "../services/tenant.service.js";
import {
  createTenantInviteService,
  listTenantInvitesService,
  revokeTenantInviteService,
} from "../services/invite.service.js";

const getRequestContext = (req: Request) => {
  const tenant = req.tenant;
  const userId = req.session.userId;
  if (!tenant || !userId) return null;
  return { tenant, userId };
};

export const getTenantController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await getTenantSummaryService(
      context.tenant.id,
      context.userId,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Business retrieved.",
      body: result.tenant,
    });
  },
);

export const listTenantMembersController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await listTenantMembersService(
      context.tenant.id,
      context.userId,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Team members retrieved.",
      body: result.members,
    });
  },
);

export const updateTenantMemberRoleController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const targetUserId = req.params.userId;
    if (typeof targetUserId !== "string") {
      return sendErrorResponse(res, 400, "Invalid team member.");
    }

    const result = await updateTenantMemberRoleService({
      tenantId: context.tenant.id,
      actorId: context.userId,
      actorRole: context.tenant.role,
      targetUserId,
      role: req.body.role,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Team member role updated.",
      body: result.member,
    });
  },
);

export const removeTenantMemberController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const targetUserId = req.params.userId;
    if (typeof targetUserId !== "string") {
      return sendErrorResponse(res, 400, "Invalid team member.");
    }

    const result = await removeTenantMemberService({
      tenantId: context.tenant.id,
      actorId: context.userId,
      actorRole: context.tenant.role,
      targetUserId,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { message: result.message },
    });
  },
);

export const listTenantInvitesController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await listTenantInvitesService(context.tenant.id);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Invitations retrieved.",
      body: result.invites,
    });
  },
);

export const createTenantInviteController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await createTenantInviteService({
      tenantId: context.tenant.id,
      invitedById: context.userId,
      actorRole: context.tenant.role,
      email: req.body.email,
      role: req.body.role,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 201, {
      success: true,
      message: result.invite.resent
        ? "Invitation resent."
        : "Invitation sent.",
      body: result.invite,
    });
  },
);

export const revokeTenantInviteController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const inviteId = req.params.inviteId;
    if (typeof inviteId !== "string") {
      return sendErrorResponse(res, 400, "Invalid invitation.");
    }

    const result = await revokeTenantInviteService({
      tenantId: context.tenant.id,
      inviteId,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: { message: result.message },
    });
  },
);
