// No `implements Clock`: shared/ never imports a module, and each module declares its own Clock
// port. TypeScript matches the shape, and each module's wiring checks it (`(): Clock => ...`).
export class SystemClock {
  now(): Date {
    return new Date();
  }
}
