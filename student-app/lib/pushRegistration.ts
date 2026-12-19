const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 30_000;

export function createPushRegistrationScheduler(
  register: () => Promise<boolean>,
  now: () => number = Date.now,
) {
  let running = false;
  let stopped = false;
  let refreshRequested = true;
  let nextAttempt = 0;

  async function check(force = false) {
    if (stopped) return;
    if (force) {
      refreshRequested = true;
      nextAttempt = 0;
    }
    if (running || now() < nextAttempt) return;
    running = true;
    refreshRequested = false;
    try {
      const completed = await register();
      nextAttempt = now() + (completed ? REFRESH_INTERVAL_MS : RETRY_INTERVAL_MS);
    } catch {
      nextAttempt = now() + RETRY_INTERVAL_MS;
    } finally {
      running = false;
      if (refreshRequested && !stopped) {
        nextAttempt = 0;
        void check();
      }
    }
  }

  return { check, stop: () => { stopped = true; } };
}
