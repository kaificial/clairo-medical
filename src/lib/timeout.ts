export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`took longer than ${ms}ms`);
    this.name = "TimeoutError";
  }
}

/**
 * Waits for `promise`, but gives up with a TimeoutError after `ms`. The timer
 * is always cleared, so a promise that wins the race leaves nothing behind.
 */
export async function withTimeout<T>(
  promise: T | PromiseLike<T>,
  ms: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
