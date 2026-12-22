import { Router } from "express";
import { deleteFile, uploadFile } from "../controllers/upload.controller.js";
import {
  requireTenant,
  requireTenantRole,
  requireVerifiedEmail,
  verifySession,
} from "../middlewares/auth.middleware.js";
import { validateFormData } from "../middlewares/schema.middleware.js";
import { DeleteMediaSchema, UploadSchema } from "../libs/validations.js";
import { customRateLimiter } from "../middlewares/ratelimit.middleware.js";

const router = Router();

router.use(
  verifySession,
  requireVerifiedEmail,
  requireTenant,
  requireTenantRole("owner", "manager"),
);

router.post(
  "/",
  customRateLimiter(5),
  validateFormData(UploadSchema),
  uploadFile,
);
router.delete(
  "/delete",
  customRateLimiter(5),
  validateFormData(DeleteMediaSchema),
  deleteFile,
);

export default router;
