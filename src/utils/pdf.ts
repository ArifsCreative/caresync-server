/**
 * A small PDF writer: one A4 page with text and coloured boxes, in the Helvetica that every PDF reader has.
 * Positions are in points from the top left corner.
 */
export const PAGE = { width: 595, height: 842 };

export type Color = [red: number, green: number, blue: number];

interface TextStyle {
  size?: number;
  bold?: boolean;
  color?: Color;
  align?: "left" | "right";
}

/** How wide each character from space to ~ is, in thousandths of the font size. */
const widths = {
  regular: [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
    556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
    500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469,
    556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
    278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
  ],
  bold: [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
    556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278,
    556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584,
    556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556,
    333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
  ],
};

const typed: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "..." };

/** Helvetica has Latin letters only. Accents are kept, and null means the text needs another script, such as Bangla. */
export function toLatin(text: string): string | null {
  const plain = text
    .normalize("NFC")
    .replace(/[‘’“”–—…]/g, (character) => typed[character]!)
    .replace(/\s+/g, " ")
    .trim();
  return /^[\x20-\x7e\xa1-\xff]*$/.test(plain) ? plain : null;
}

export function textWidth(text: string, size: number, bold = false): number {
  const table = bold ? widths.bold : widths.regular;
  // An accented letter is as wide as the letter under the accent.
  const letters = text.normalize("NFD").replace(/\p{M}/gu, "");
  return [...letters].reduce((sum, letter) => sum + (table[letter.charCodeAt(0) - 32] ?? 600), 0) * (size / 1000);
}

/** Breaks text into lines that fit. A word that is too long for a line is cut. */
export function wrapText(text: string, width: number, size: number, bold = false): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && textWidth(`${line} ${word}`, size, bold) > width) {
      lines.push(line);
      line = "";
    }
    line = line ? `${line} ${word}` : word;
    while (textWidth(line, size, bold) > width) {
      let end = line.length - 1;
      while (end > 1 && textWidth(line.slice(0, end), size, bold) > width) end--;
      lines.push(line.slice(0, end));
      line = line.slice(end);
    }
  }
  return line ? [...lines, line] : lines;
}

const paint = (color: Color) => color.map((part) => (part / 255).toFixed(3)).join(" ");
const place = (value: number) => value.toFixed(2);
/** Brackets and backslashes mean something in a PDF, so text from people must not contain them bare. */
const quote = (text: string) => `(${text.replace(/[\\()]/g, "\\$&")})`;

export class PdfPage {
  private readonly drawing: string[] = [];

  constructor(private readonly title: string) {}

  box(x: number, y: number, width: number, height: number, color: Color): void {
    const corner = [x, PAGE.height - y - height, width, height].map(place).join(" ");
    this.drawing.push(`${paint(color)} rg ${corner} re f`);
  }

  /** Writes one line. y is the line the letters stand on. */
  text(text: string, x: number, y: number, { size = 10, bold = false, color = [0, 0, 0], align }: TextStyle = {}): void {
    const latin = toLatin(text);
    if (latin === null) throw new Error("This text has letters that the PDF font does not have.");
    const left = align === "right" ? x - textWidth(latin, size, bold) : x;
    const position = `${place(left)} ${place(PAGE.height - y)}`;
    this.drawing.push(`BT ${paint(color)} rg /${bold ? "F2" : "F1"} ${size} Tf ${position} Td ${quote(latin)} Tj ET`);
  }

  toBuffer(): Buffer {
    const content = this.drawing.join("\n");
    const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R /Lang (en) /ViewerPreferences << /DisplayDocTitle true >> >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] ` +
        "/Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
      font("Helvetica"),
      font("Helvetica-Bold"),
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      `<< /Title ${quote(toLatin(this.title) ?? "Document")} /Producer (CareSync) >>`,
    ];

    // The table at the end says at which byte each object starts. In latin1 one character is one byte.
    let file = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const starts = objects.map((object, index) => {
      const start = file.length;
      file += `${index + 1} 0 obj\n${object}\nendobj\n`;
      return start;
    });
    const table = starts.map((start) => `${String(start).padStart(10, "0")} 00000 n \n`).join("");
    const size = objects.length + 1;
    file +=
      `xref\n0 ${size}\n0000000000 65535 f \n${table}` +
      `trailer\n<< /Size ${size} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${file.length}\n%%EOF\n`;
    return Buffer.from(file, "latin1");
  }
}
