import { useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * False on the server and in the browser's first draw, true after it. For text read from the clock: the server's clock
 * reads another second (and may be in another timezone), and a page whose text differs between the two is React error 418.
 */
export function useInBrowser(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}
