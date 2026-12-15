/**
 * Limits concurrent place-photo mirrors so large area lists (e.g. Chania)
 * do not stampede Cloud Functions / Places / Firestore on every page open.
 */

const DEFAULT_CONCURRENCY = 3;

type QueueTask<T> = {
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

const queue: QueueTask<unknown>[] = [];
let active = 0;

function pump() {
  while (active < DEFAULT_CONCURRENCY && queue.length > 0) {
    const task = queue.shift();
    if (!task) return;
    active += 1;
    task
      .run()
      .then((value) => task.resolve(value))
      .catch((err) => task.reject(err))
      .finally(() => {
        active -= 1;
        pump();
      });
  }
}

/** Run `fn` when a mirror slot is free (max 3 concurrent). */
export function enqueuePhotoMirror<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    queue.push({
      run: fn as () => Promise<unknown>,
      resolve: resolve as (value: unknown) => void,
      reject,
    });
    pump();
  });
}
