const ASCII_ONLY = /^[\x20-\x7e]*$/;

/** The address as the browser would call it, so a look-alike letter in the host shows as `xn--`. */
export function visibleAddress(baseUrl: string): string {
  return ASCII_ONLY.test(baseUrl) || !URL.canParse(baseUrl) ? baseUrl : new URL(baseUrl).href;
}
