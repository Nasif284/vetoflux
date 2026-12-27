export const UPSTREAM_FIELD_COPY = {
  name: "Use 2 to 50 lowercase letters, numbers, - and _",
  nameTaken: "That name is already used in this workspace.",
  headerName: "Use letters, numbers and dashes, like X-Api-Key",
  headerForbidden: "This header can’t be used.",
  credentialRequired: "This auth type needs a credential.",
  credentialCharacters: "Use plain letters, digits and symbols.",
  credentialSpaces: "Remove the spaces at the start and end.",
  usernameNotAllowed: "Use no colon, and no spaces at the start or end.",
  usernameLength: "Use up to 256 characters.",
  credentialLength: "Use up to 4,096 characters.",
  provider: "Pick a provider from the list",
  transport: "Pick a transport from the list",
  authType: "Pick a type from the list",
} as const;

export function urlCopy(rule: string): string {
  switch (rule) {
    case "https_only":
    case "required":
      return "Use an https:// URL.";
    case "private_address":
      return "Use a public address.";
    case "length":
    case "maxLength":
      return "Use up to 2,048 characters.";
    default:
      return "Use a URL without credentials, query or fragment.";
  }
}

export function headerNameCopy(rule: string): string {
  return rule === "forbidden_header"
    ? UPSTREAM_FIELD_COPY.headerForbidden
    : UPSTREAM_FIELD_COPY.headerName;
}

export function credentialCopy(rule: string): string {
  switch (rule) {
    case "printable_ascii":
      return UPSTREAM_FIELD_COPY.credentialCharacters;
    case "not_allowed":
      return UPSTREAM_FIELD_COPY.credentialSpaces;
    case "length":
    case "maxLength":
      return UPSTREAM_FIELD_COPY.credentialLength;
    default:
      return UPSTREAM_FIELD_COPY.credentialRequired;
  }
}

export function usernameCopy(rule: string): string {
  switch (rule) {
    case "not_allowed":
      return UPSTREAM_FIELD_COPY.usernameNotAllowed;
    case "length":
    case "maxLength":
      return UPSTREAM_FIELD_COPY.usernameLength;
    default:
      return credentialCopy(rule);
  }
}
