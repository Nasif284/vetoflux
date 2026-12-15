// Shared: identity and workspaces queue these; email-delivery sends them (the template CHECK).
export const EmailTemplates = Object.freeze({
  INVITE: "invite",
  PASSWORD_RESET: "password_reset",
  SIGNUP_CONTINUE: "signup_continue",
  SIGNUP_EXISTING_ACCOUNT: "signup_existing_account",
} as const);

export type EmailTemplateName = (typeof EmailTemplates)[keyof typeof EmailTemplates];

export const EMAIL_TEMPLATE_VALUES: readonly EmailTemplateName[] = Object.freeze(
  Object.values(EmailTemplates),
);
