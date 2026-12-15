// The same list as the ck_user_action_tokens__purpose CHECK.
export const ActionTokenPurposes = Object.freeze({
  PASSWORD_RESET: "password_reset",
} as const);

export type ActionTokenPurposeName = (typeof ActionTokenPurposes)[keyof typeof ActionTokenPurposes];

export const ACTION_TOKEN_PURPOSE_VALUES: readonly ActionTokenPurposeName[] = Object.freeze(
  Object.values(ActionTokenPurposes),
);
