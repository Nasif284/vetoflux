/** Shared by the fakes, so a test can assert what happened before what. */
export class EventLog {
  readonly events: string[] = [];

  add(event: string): void {
    this.events.push(event);
  }
}
