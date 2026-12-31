import type {
  IPolicyToValidate,
  IPolicyValidator,
  IPolicyValidatorAnswer,
} from "../../../../src/modules/policies/application/ports/services/policy-validator.port.ts";

type Script = (policy: IPolicyToValidate) => IPolicyValidatorAnswer;

export class ScriptedPolicyValidator implements IPolicyValidator {
  readonly calls: IPolicyToValidate[] = [];
  readonly calledWhileTransactionOpen: boolean[] = [];
  readonly #scripts: Script[] = [];
  #isTransactionOpen: () => boolean = () => false;
  #duringCall: (() => Promise<void>) | null = null;

  willAnswer(script: Script): void {
    this.#scripts.push(script);
  }

  willFail(failure: Error): void {
    this.#scripts.push(() => {
      throw failure;
    });
  }

  watchTransaction(isOpen: () => boolean): void {
    this.#isTransactionOpen = isOpen;
  }

  duringNextCall(action: () => Promise<void>): void {
    this.#duringCall = action;
  }

  async validate(policy: IPolicyToValidate): Promise<IPolicyValidatorAnswer> {
    this.calls.push(policy);
    this.calledWhileTransactionOpen.push(this.#isTransactionOpen());
    const action = this.#duringCall;
    this.#duringCall = null;
    if (action !== null) {
      await action();
    }
    const script = this.#scripts.shift();
    if (script === undefined) {
      throw new Error("The policy validator was called with no scripted answer left");
    }
    return script(policy);
  }
}
