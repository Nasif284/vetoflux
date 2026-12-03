/** The current time. Use cases ask this port instead of calling `new Date()`, so tests control time. */
export interface Clock {
  now(): Date;
}
