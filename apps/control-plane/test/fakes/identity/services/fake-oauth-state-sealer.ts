import type {
  IOAuthState,
  IOAuthStateSealer,
} from "../../../../src/modules/identity/application/ports/services/oauth-state-sealer.port.ts";

function copyOf(state: IOAuthState): IOAuthState {
  return { ...state, expiresAt: new Date(state.expiresAt.getTime()) };
}

export class FakeOAuthStateSealer implements IOAuthStateSealer {
  readonly sealedStates: IOAuthState[] = [];

  seal(state: IOAuthState): string {
    this.sealedStates.push(copyOf(state));
    return `sealed-state-${String(this.sealedStates.length)}`;
  }

  open(sealed: string): IOAuthState | null {
    const match = /^sealed-state-(\d+)$/.exec(sealed);
    const stored = match?.[1] === undefined ? undefined : this.sealedStates[Number(match[1]) - 1];
    return stored === undefined ? null : copyOf(stored);
  }
}
