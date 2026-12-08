import type {
  OAuthState,
  OAuthStateSealer,
} from "../../../../src/modules/identity/application/ports/services/oauth-state-sealer.port.ts";

function copyOf(state: OAuthState): OAuthState {
  return { ...state, expiresAt: new Date(state.expiresAt.getTime()) };
}

// The real adapter encrypts and authenticates the state; this fake only round-trips it.
export class FakeOAuthStateSealer implements OAuthStateSealer {
  readonly sealedStates: OAuthState[] = [];

  seal(state: OAuthState): string {
    this.sealedStates.push(copyOf(state));
    return `sealed-state-${String(this.sealedStates.length)}`;
  }

  open(sealed: string): OAuthState | null {
    const match = /^sealed-state-(\d+)$/.exec(sealed);
    const stored = match?.[1] === undefined ? undefined : this.sealedStates[Number(match[1]) - 1];
    return stored === undefined ? null : copyOf(stored);
  }
}
