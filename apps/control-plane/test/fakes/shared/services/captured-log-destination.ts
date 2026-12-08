/** A log destination that keeps every line in memory, so tests stay silent and can read them. */
export class CapturedLogDestination {
  readonly #lines: string[] = [];

  write(line: string): void {
    this.#lines.push(line);
  }

  /** The raw lines, as written. */
  lines(): string[] {
    return [...this.#lines];
  }

  /** Every line parsed as a JSON object. */
  entries(): Record<string, unknown>[] {
    return this.#lines
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }
}
