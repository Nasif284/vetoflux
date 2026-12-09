// Wraps an object so every method call is appended to a shared log as "<label>.<method>".
// Methods run on the original object (bound), so classes with #private fields keep working.
export function recordCalls<T extends object>(target: T, label: string, log: string[]): T {
  return new Proxy(target, {
    get(original, property) {
      const value: unknown = Reflect.get(original, property, original);
      if (typeof value !== "function") {
        return value;
      }
      return (...args: unknown[]): unknown => {
        log.push(`${label}.${String(property)}`);
        return (value as (...callArgs: unknown[]) => unknown).apply(original, args);
      };
    },
  });
}
