// Logs every method call as "<label>.<method>", bound so #private fields keep working.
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
