/**
 * Let the event loop run whatever is waiting: a click on cancel, a repaint. A message and not a timer, because
 * browsers slow the timers of a tab in the background down to one a second or less.
 */
export const breathe = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

/** The longest a loop should hold the main thread, in milliseconds: about a frame. */
export const SLICE_MS = 16;
