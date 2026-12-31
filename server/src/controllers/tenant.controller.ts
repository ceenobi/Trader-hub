import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import {
  getTenantSummaryService,
  listBanksService,
  listTenantMembersService,
  removeTenantMemberService,
  setAiOrderCaptureService,
  setPayoutAccountService,
  updateBusinessProfileService,
  updateTenantMemberRoleService,
} from "../services/tenant.service.js";
import {
  createTenantInviteService,
  listTenantInvitesService,
  revokeTenantInviteService,
} from "../services/invite.service.js";
import {
  getVerificationStatusService,
  submitVerificationService,
} from "../services/verification.service.js";
import { clientIpFromRequest } from "../libs/client-ip.js";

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
      context.tenant.role,
      context.tenant.storeIds,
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
      storeIds: req.body.storeIds,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Team member updated.",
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
      actorScope: context.tenant.storeIds,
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

    const result = await listTenantInvitesService(
      context.tenant.id,
      context.tenant.role,
      context.tenant.storeIds,
    );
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
      actorScope: context.tenant.storeIds,
      email: req.body.email,
      role: req.body.role,
      storeIds: req.body.storeIds,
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
      actorRole: context.tenant.role,
      actorScope: context.tenant.storeIds,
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

export const updateBusinessProfileController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await updateBusinessProfileService(
      context.tenant.id,
      context.userId,
      req.body,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Business profile updated.",
      body: result.profile,
    });
  },
);

export const setPayoutAccountController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await setPayoutAccountService(
      context.tenant.id,
      req.body,
      context.userId,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Payout account saved.",
      body: result.payoutAccount,
    });
  },
);

export const clearPayoutAccountController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await setPayoutAccountService(
      context.tenant.id,
      null,
      context.userId,
    );
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Payout account removed.",
      body: {},
    });
  },
);

export const getVerificationController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await getVerificationStatusService(context.tenant.id);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Verification status retrieved.",
      body: result.verification,
    });
  },
);

export const submitVerificationController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }
    const result = await submitVerificationService({
      tenantId: context.tenant.id,
      ownerId: context.userId,
      input: req.body,
      actor: {
        ip: clientIpFromRequest(req),
        userAgent: req.get("user-agent") ?? undefined,
      },
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }
    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.message,
      body: result.verification,
    });
  },
);

export const listBanksController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    try {
      const banks = await listBanksService();
      return sendSuccessResponse(res, 200, {
        success: true,
        message: "Banks retrieved.",
        body: banks,
      });
    } catch (error) {
      return sendErrorResponse(
        res,
        502,
        error instanceof Error ? error.message : "Could not load banks.",
      );
    }
  },
);

export const setAiOrderCaptureController = tryCatchFn(
  async (req: Request, res: Response) => {
    const context = getRequestContext(req);
    if (!context) {
      return sendErrorResponse(res, 401, "Access denied. Please log in.");
    }

    const result = await setAiOrderCaptureService({
      tenantId: context.tenant.id,
      actorId: context.userId,
      enabled: req.body.enabled,
    });
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: result.aiEnabled
        ? "Order capture turned on."
        : "Order capture turned off.",
      body: { aiEnabled: result.aiEnabled },
    });
  },
);
