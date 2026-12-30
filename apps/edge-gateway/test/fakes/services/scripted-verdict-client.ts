import type {
  IVerdictClient,
  IVerdictRequest,
} from "../../../src/application/ports/services/verdict-client.port.ts";
import { Verdicts, type Verdict } from "../../../src/domain/enums/verdict.enum.ts";
import type { EventLog } from "./event-log.ts";

/** The only client that can answer allow; production wiring has none. */
export class ScriptedVerdictClient implements IVerdictClient {
  readonly requests: IVerdictRequest[] = [];
  onEvaluate: () => void = () => undefined;
  readonly #log: EventLog;
  #script: () => Promise<Verdict> = () => Promise.resolve(Verdicts.ALLOW);
  #release: (verdict: Verdict) => void = () => undefined;

  constructor(log: EventLog) {
    this.#log = log;
  }

  /** Takes any value, so a test can answer with one that is not a verdict. */
  answers(value: unknown): void {
    this.#script = () => Promise.resolve(value as Verdict);
  }

  rejects(error: Error): void {
    this.#script = () => Promise.reject(error);
  }

  throwsAtOnce(error: Error): void {
    this.#script = () => {
      throw error;
    };
  }

  /** Stays silent until `answerLate` is called. */
  neverAnswers(): void {
    this.#script = () =>
      new Promise<Verdict>((resolve) => {
        this.#release = resolve;
      });
  }

  answerLate(verdict: Verdict): void {
    this.#release(verdict);
  }

  evaluate(request: IVerdictRequest): Promise<Verdict> {
    this.#log.add("verdict");
    this.requests.push(request);
    this.onEvaluate();
    return this.#script();
  }
}
