import * as React from "react";

export function useIsMobile({
  MOBILE_BREAKPOINT,
}: {
  MOBILE_BREAKPOINT: number;
}) {
  const mediaQuery = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`;
  const subscribe = React.useCallback(
    (onStoreChange: () => void) => {
      const mql = window.matchMedia(mediaQuery);
      mql.addEventListener("change", onStoreChange);
      return () => mql.removeEventListener("change", onStoreChange);
    },
    [mediaQuery],
  );
  const getSnapshot = React.useCallback(
    () => window.matchMedia(mediaQuery).matches,
    [mediaQuery],
  );

  return React.useSyncExternalStore(subscribe, getSnapshot, () => false);
}
