const EMAIL = /[^\s@<>]+@[^\s@<>]+\.\p{L}{2,}/gu;
/** Eight or more digits, Bangla ones too, even when spaces or dashes split them: phones, NID and card numbers. */
const LONG_NUMBER = /\+?[\d০-৯](?:[\s-]?[\d০-৯]){7,}/g;

const escape = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");

/** Takes out what could identify the person before a message leaves our server. */
export function redact(text: string, accountName: string): string {
  let safe = text.replace(EMAIL, "[email]").replace(LONG_NUMBER, "[number]");
  const names = accountName.split(/\s+/).filter((part) => part.length >= 3);
  for (const name of names) {
    // \b does not know Bangla letters, so the edges are spelled out.
    const whole = new RegExp(`(?<![\\p{L}\\p{M}])${escape(name)}(?![\\p{L}\\p{M}])`, "giu");
    safe = safe.replace(whole, "[name]");
  }
  return safe;
}
