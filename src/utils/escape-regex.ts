/** Makes typed text safe inside a pattern, so it is always searched for as it is and never run. */
export function escapeRegex(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
}
