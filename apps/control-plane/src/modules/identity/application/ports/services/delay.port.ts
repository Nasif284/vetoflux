export interface Delay {
  until(deadline: Date): Promise<void>;
}
