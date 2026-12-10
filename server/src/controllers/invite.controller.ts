import type { Request, Response } from "express";
import tryCatchFn from "../libs/tryCatchFn.js";
import {
  sendErrorResponse,
  sendSuccessResponse,
} from "../libs/response-handlers.js";
import { regenerateSession, saveSession } from "../libs/session.js";
import {
  acceptTenantInviteService,
  getTenantInviteService,
} from "../services/invite.service.js";

export const getTenantInviteController = tryCatchFn(
  async (req: Request, res: Response) => {
    const token = req.params.token;
    if (typeof token !== "string") {
      return sendErrorResponse(res, 400, "Invalid invitation link.");
    }

    const result = await getTenantInviteService(token);
    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Invitation retrieved.",
      body: result.invite,
    });
  },
);

export const acceptTenantInviteController = tryCatchFn(
  async (req: Request, res: Response) => {
    const result = await acceptTenantInviteService({
      token: req.body.token,
      name: req.body.name,
      phone: req.body.phone,
      password: req.body.password,
      sessionUserId: req.session.userId,
    });

    if (!result.success) {
      return sendErrorResponse(res, result.status, result.message);
    }

    if (result.requiresLogin) {
      return sendSuccessResponse(res, 200, {
        success: true,
        message: result.alreadyMember
          ? "You are already on this team. Log in to continue."
          : "Invitation accepted. Log in to continue.",
        body: {
          requiresLogin: true,
          alreadyMember: result.alreadyMember,
        },
      });
    }

    if (result.user) {
      await regenerateSession(req);
      req.session.userId = result.user._id;
      req.session.role = result.user.role;
      req.session.tenantId = result.user.tenantId;
      req.session.tenantRole = result.user.tenantRole;
      await saveSession(req);
    }

    return sendSuccessResponse(res, 200, {
      success: true,
      message: "Invitation accepted. Welcome to the team.",
      body: {
        requiresLogin: false,
        alreadyMember: result.alreadyMember,
        user: result.user,
      },
    });
  },
);
