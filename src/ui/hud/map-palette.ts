export function readPalette() {
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string) => styles.getPropertyValue(name).trim();
  return {
    ground: read("--color-asphalt"),
    street: read("--color-muted"),
    route: read("--color-lane-yellow"),
    mark: read("--color-sign-white"),
    sign: read("--color-sign-green"),
    next: read("--color-sign-green-bright"),
    traffic: read("--color-detour-orange"),
    ghost: read("--color-ghost"),
    closed: read("--color-detour-orange"),
  };
}
