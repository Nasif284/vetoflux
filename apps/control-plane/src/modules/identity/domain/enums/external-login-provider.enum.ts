// The same list as the ck_user_external_logins__provider CHECK.
export const ExternalLoginProviders = Object.freeze({
  GOOGLE: "google",
} as const);

export type ExternalLoginProvider =
  (typeof ExternalLoginProviders)[keyof typeof ExternalLoginProviders];

export const EXTERNAL_LOGIN_PROVIDER_VALUES: readonly ExternalLoginProvider[] = Object.freeze(
  Object.values(ExternalLoginProviders),
);
