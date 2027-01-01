import { env } from "../config/keys.js";
import {
  resolveBetaAgreement,
  type ActiveBetaAgreement,
} from "../libs/beta-agreement.js";

export const getBetaAgreementStatusService = (
  active: ActiveBetaAgreement = resolveBetaAgreement(
    env.BETA_AGREEMENT_VERSION,
  ),
): ActiveBetaAgreement => active;
