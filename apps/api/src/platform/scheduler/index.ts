// Calls the task every `ms` until the returned function is called. A port, so tests drive the
// cycles by hand.
export type Repeater = (task: () => Promise<void>, ms: number) => () => void;

export const repeatWithTimer: Repeater = (task, ms) => {
  const timer = setInterval(() => void task(), ms);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
};
