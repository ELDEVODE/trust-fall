export function matchMedia(query: string): boolean {
  return window.matchMedia(query).matches;
}
