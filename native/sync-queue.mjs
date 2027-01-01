export function createSyncQueue(sync) {
  let running;
  let pending;
  return function enqueue(login) {
    pending = login;
    if (!running) running = Promise.resolve().then(async () => {
      try {
        let result;
        while (pending) {
          const next = pending;
          pending = null;
          try {
            result = await sync(next);
          } catch (error) {
            if (!pending) throw error;
          }
        }
        return result;
      } finally {
        running = null;
        pending = null;
      }
    });
    return running;
  };
}
