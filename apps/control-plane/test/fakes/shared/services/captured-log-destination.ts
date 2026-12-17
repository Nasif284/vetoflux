export class CapturedLogDestination {
  readonly #lines: string[] = [];

  write(line: string): void {
    this.#lines.push(line);
  }

  lines(): string[] {
    return [...this.#lines];
  }

  entries(): Record<string, unknown>[] {
    return this.#lines
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }
}
