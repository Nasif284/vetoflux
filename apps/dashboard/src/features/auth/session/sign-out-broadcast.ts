const CHANNEL_NAME = "vetoflux-session";

export interface SignOutBroadcast {
  broadcastSignOut(): void;
  close(): void;
}

function isSignedOutMessage(data: unknown): boolean {
  if (typeof data !== "object" || data === null) {
    return false;
  }
  return Object.getOwnPropertyDescriptor(data, "type")?.value === "signed-out";
}

/**
 * Coordinates sign-out across browser tabs without transmitting tokens.
 */
export function createSignOutBroadcast(onRemoteSignOut: () => void): SignOutBroadcast {
  if (typeof BroadcastChannel === "undefined") {
    return {
      broadcastSignOut(): void {},
      close(): void {},
    };
  }

  const channel = new BroadcastChannel(CHANNEL_NAME);
  const handleMessage = (event: MessageEvent<unknown>): void => {
    if (isSignedOutMessage(event.data)) {
      onRemoteSignOut();
    }
  };
  channel.addEventListener("message", handleMessage);

  return {
    broadcastSignOut(): void {
      // Security: broadcast only the sign-out signal, never an access or refresh token.
      channel.postMessage({ type: "signed-out" });
    },
    close(): void {
      channel.removeEventListener("message", handleMessage);
      channel.close();
    },
  };
}
