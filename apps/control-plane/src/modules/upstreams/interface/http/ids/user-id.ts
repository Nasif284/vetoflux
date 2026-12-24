export function toPublicUserId(uuid: string): string {
  return `usr_${uuid.replaceAll("-", "").toLowerCase()}`;
}
