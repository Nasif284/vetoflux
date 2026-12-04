// Dependency-injection tokens for the guards. Injected with @Inject(TOKEN): S4 has no
// emitDecoratorMetadata (spec Q2).

export const AUTHENTICATE_ACCESS_TOKEN = Symbol("AUTHENTICATE_ACCESS_TOKEN");
export const AUTHORIZE_WORKSPACE_ACTION = Symbol("AUTHORIZE_WORKSPACE_ACTION");
