// No `implements Clock`: shared/ never imports a module; each module's wiring checks the shape.
export class SystemClock {
  now(): Date {
    return new Date();
  }
}
