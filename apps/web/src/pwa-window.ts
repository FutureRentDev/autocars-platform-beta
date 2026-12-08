export const pwaWindowModeRequest = "AUTOCARS_WINDOW_MODE";

export function isStandaloneWindow() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}
