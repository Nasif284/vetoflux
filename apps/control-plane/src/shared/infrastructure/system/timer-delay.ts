export class TimerDelay {
  until(deadline: Date): Promise<void> {
    const waitMs = deadline.getTime() - Date.now();
    if (waitMs <= 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      setTimeout(resolve, waitMs);
    });
  }
}
