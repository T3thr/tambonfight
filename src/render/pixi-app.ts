import type { Application, ApplicationOptions } from "pixi.js";

export type PixiApp = Pick<Application, "init" | "destroy">;

/**
 * Start a PixiJS application for a React effect, and return the effect's cleanup.
 *
 * `init()` is asynchronous and `destroy()` throws on an application that is not ready yet. StrictMode unmounts
 * every effect right after its first run, so the cleanup regularly comes first. It then only leaves a note, and
 * the application is destroyed the moment it is ready, without `onReady` ever seeing it.
 */
export function mountPixi<App extends PixiApp>(
  app: App,
  options: Partial<ApplicationOptions>,
  onReady: (app: App) => void,
  onError: (error: unknown) => void,
): () => void {
  let unmounted = false;
  let ready = false;
  const destroy = () => app.destroy({ removeView: true }, { children: true });

  app.init(options).then(
    () => {
      ready = true;
      if (unmounted) destroy();
      else onReady(app);
    },
    (error: unknown) => {
      if (!unmounted) onError(error);
    },
  );
  return () => {
    if (unmounted) return;
    unmounted = true;
    if (ready) destroy();
  };
}
