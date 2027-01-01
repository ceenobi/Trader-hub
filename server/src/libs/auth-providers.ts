/**
 * Google OAuth configuration shared by Better Auth and the public providers
 * endpoint. Both read the same gate-aware decision so the client can never show
 * a provider the server omitted.
 */
export type GoogleSocialProvider = {
  google: {
    clientId: string;
    clientSecret: string;
    prompt: "select_account";
  };
};

type GoogleProviderOptions = {
  clientId: string | undefined;
  clientSecret: string | undefined;
  betaAgreementEnabled: boolean;
};

export const googleProviderEnabled = ({
  clientId,
  clientSecret,
  betaAgreementEnabled,
}: GoogleProviderOptions): boolean =>
  Boolean(clientId && clientSecret) && !betaAgreementEnabled;

export const resolveGoogleSocialProvider = (
  options: GoogleProviderOptions,
): Partial<GoogleSocialProvider> => {
  const { clientId, clientSecret } = options;
  if (!googleProviderEnabled(options) || !clientId || !clientSecret) {
    return {};
  }
  return {
    google: {
      clientId,
      clientSecret,
      prompt: "select_account",
    },
  };
};
