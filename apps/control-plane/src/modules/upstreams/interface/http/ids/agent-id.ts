// The agents module owns agent ids; this module only formats the ones it shows.
export function toPublicAgentId(uuid: string): string {
  return `agt_${uuid}`;
}
