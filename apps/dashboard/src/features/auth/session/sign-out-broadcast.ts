const CHANNEL_NAME = "vetoflux-session";

export interface ISignOutBroadcast {
  connect(): () => void;
  broadcastSignOut(): void;
}

function isSignedOutMessage(data: unknown): boolean {
  if (typeof data !== "object" || data === null) {
    return false;
  }
  return Object.getOwnPropertyDescriptor(data, "type")?.value === "signed-out";
}

/**
 * Coordinates sign-out across browser tabs without transmitting tokens.
 * Supports reconnect on React StrictMode mount/cleanup cycles.
 */
export function createSignOutBroadcast(onRemoteSignOut: () => void): ISignOutBroadcast {
  let activeChannel: BroadcastChannel | null = null;

  return {
    connect(): () => void {
      if (typeof BroadcastChannel === "undefined") {
        return () => {};
      }
      const channel = new BroadcastChannel(CHANNEL_NAME);
      const handleMessage = (event: MessageEvent<unknown>): void => {
        if (isSignedOutMessage(event.data)) {
          onRemoteSignOut();
        }
      };
      channel.addEventListener("message", handleMessage);
      activeChannel = channel;

      return () => {
        channel.removeEventListener("message", handleMessage);
        channel.close();
        if (activeChannel === channel) {
          activeChannel = null;
        }
      };
    },
    broadcastSignOut(): void {
      if (typeof BroadcastChannel === "undefined") {
        return;
      }
      // Security: broadcast only the sign-out signal, never an access or refresh token.
      if (activeChannel !== null) {
        activeChannel.postMessage({ type: "signed-out" });
        return;
      }
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channel.postMessage({ type: "signed-out" });
      channel.close();
    },
  };
}
