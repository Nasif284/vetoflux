export interface IDelay {
  until(deadline: Date): Promise<void>;
}
