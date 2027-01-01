import { config } from "dotenv";
import { resolveBetaAgreement } from "../libs/beta-agreement.js";
import { isValidPremblySecretKey } from "../libs/prembly.js";

//load up env keys oonly in dev enviornment
if (process.env.NODE_ENV !== "production") {
  config();
}

interface EnvSpec {
  key: string;
  required?: boolean;
}

const ENV_VARS: EnvSpec[] = [
  { key: "MONGO_URI", required: true },
  { key: "NODE_ENV", required: true },
  { key: "DB_NAME", required: true },
  { key: "INVOICE_TOKEN_SECRET", required: true },
  { key: "GOOGLE_CLIENT_ID", required: false },
  { key: "GOOGLE_CLIENT_SECRET", required: false },
  { key: "POSTHOG_KEY", required: false },
  { key: "POSTHOG_HOST", required: false },
  { key: "SENTRY_DSN", required: false },
  { key: "SENTRY_ENVIRONMENT", required: false },
  { key: "SENTRY_RELEASE", required: false },
  { key: "SENTRY_TRACES_SAMPLE_RATE", required: false },
  { key: "BETTER_AUTH_SECRET", required: true },
  { key: "BETTER_AUTH_URL", required: false },
  { key: "CRON_SECRET", required: true },
  { key: "BREVO_API_KEY", required: true },
  { key: "EMAIL_OWNER", required: false },
  { key: "CLIENT_URL", required: true },
  { key: "ALLOWED_ORIGINS", required: false },
  { key: "PUBLIC_API_URL", required: false },
  { key: "UPSTASH_REDIS_REST_URL", required: false },
  { key: "UPSTASH_REDIS_REST_TOKEN", required: false },
  { key: "QSTASH_TOKEN", required: false },
  { key: "QSTASH_CURRENT_SIGNING_KEY", required: false },
  { key: "QSTASH_NEXT_SIGNING_KEY", required: false },
  { key: "PAYSTACK_SECRET_KEY", required: true },
  { key: "PAYSTACK_PLAN_MONTHLY", required: true },
  { key: "PAYSTACK_PLAN_SIX_MONTHS", required: true },
  { key: "PAYSTACK_PLAN_ANNUAL", required: true },
  { key: "CLOUDINARY_CLOUD_NAME", required: false },
  { key: "CLOUDINARY_API_KEY", required: false },
  { key: "CLOUDINARY_SECRET_KEY", required: false },
  { key: "AI_API_KEY", required: false },
  { key: "AI_BASE_URL", required: false },
  { key: "AI_MODEL", required: false },
  { key: "AI_EMBEDDING_MODEL", required: false },
  { key: "AI_TRANSCRIPTION_MODEL", required: false },
  { key: "UPSTASH_VECTOR_REST_URL", required: false },
  { key: "UPSTASH_VECTOR_REST_TOKEN", required: false },
  // Optional: identity verification (Prembly). When unset, Tier 1
  // verification returns a 503-style unavailable response instead of rejecting.
  { key: "PREMBLY_SECRET_KEY", required: false },
  // Optional: version of the approved beta agreement to enforce. Empty/unset
  // keeps the gate off; a non-empty value must match an entry in the immutable
  // server catalog or startup fails.
  { key: "BETA_AGREEMENT_VERSION", required: false },
];

interface Env {
  readonly [key: string]: string;
}

const env: Env = process.env as Env;

//check required keys on start up
const requiredKeys = ENV_VARS.filter((item) => item.required);
//find missing keys from required keys
const missingKeys = requiredKeys.filter((item) => !env[item.key]);

if (missingKeys.length > 0) {
  throw new Error(
    `Missing required env key: ${missingKeys.map((k) => k.key).join(" , ")}`,
  );
}

// The key prefix selects sandbox/live on Prembly's single API host. Reject a
// typo at startup so a malformed key can never silently call live.
if (
  env.PREMBLY_SECRET_KEY &&
  !isValidPremblySecretKey(env.PREMBLY_SECRET_KEY)
) {
  throw new Error(
    "PREMBLY_SECRET_KEY must start with test_sk_ or live_sk_.",
  );
}

// Fail closed at startup if the beta gate names a version with no approved,
// immutable document in the catalog. An empty/unset value stays disabled.
resolveBetaAgreement(env.BETA_AGREEMENT_VERSION);

export { env };
