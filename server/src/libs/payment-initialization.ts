export const PAYMENT_INITIALIZATION_RETRY_DELAY_MS = 60_000;

// Paystack may not have recorded the transaction the instant the browser is
// redirected back. Poll the verification endpoint at most this often.
export const PAYMENT_VERIFICATION_RETRY_DELAY_MS = 5_000;

export const getPaymentInitializationOutcome = (
  responseStatus: number | undefined,
  message: string,
): "rejected" | "uncertain" => {
  const looksLikeReferenceConflict =
    /reference/i.test(message) &&
    /(duplicate|already|exist|used|unique)/i.test(message);
  const isDefiniteRejection =
    responseStatus !== undefined &&
    responseStatus >= 400 &&
    responseStatus < 500 &&
    ![408, 409, 425, 429].includes(responseStatus) &&
    !looksLikeReferenceConflict;

  return isDefiniteRejection ? "rejected" : "uncertain";
};

export const getPaymentVerificationOutcome = (
  responseStatus: number | undefined,
  message: string,
): "not_found" | "uncertain" =>
  responseStatus === 404 ||
  /transaction.{0,30}(not found|does not exist)/i.test(message)
    ? "not_found"
    : "uncertain";

export const isPaymentInitializationRetryReady = (
  lastAttemptAt: Date | undefined,
  createdAt: Date,
  now = Date.now(),
): boolean => {
  const lastAttemptTime = (lastAttemptAt ?? createdAt).getTime();
  return now - lastAttemptTime >= PAYMENT_INITIALIZATION_RETRY_DELAY_MS;
};

export const isPaymentVerificationRetryReady = (
  lastAttemptAt: Date | undefined,
  now = Date.now(),
): boolean =>
  !lastAttemptAt ||
  now - lastAttemptAt.getTime() >= PAYMENT_VERIFICATION_RETRY_DELAY_MS;
