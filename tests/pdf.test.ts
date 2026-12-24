import { describe, expect, it } from "vitest";
import { PdfPage, textWidth, toLatin, wrapText } from "../src/utils/pdf.js";

describe("pdf", () => {
  it("knows which text the font can print", () => {
    expect(toLatin("Dr. José  Rahman\n")).toBe("Dr. José Rahman");
    expect(toLatin("Ayesha’s – visit")).toBe("Ayesha's - visit");
    expect(toLatin("রিমা খাতুন")).toBeNull();
    expect(toLatin("৳900")).toBeNull();
  });

  it("wraps text and cuts words that are too long", () => {
    const lines = wrapText(`A short start ${"x".repeat(200)} and an end`, 150, 10);
    expect(lines.length).toBeGreaterThan(5);
    for (const line of lines) expect(textWidth(line, 10)).toBeLessThanOrEqual(150);
    expect(lines.join("").replaceAll(" ", "")).toBe(`Ashortstart${"x".repeat(200)}andanend`);
  });

  it("keeps text from people inside its brackets", () => {
    const page = new PdfPage("Test");
    page.text("a) Tj ET (b\\", 10, 10);
    expect(page.toBuffer().toString("latin1")).toContain("(a\\) Tj ET \\(b\\\\) Tj ET");
  });

  it("points at the right byte for every object", () => {
    const page = new PdfPage("José");
    page.text("José", 10, 10);
    const file = page.toBuffer().toString("latin1");
    const table = Number(/startxref\n(\d+)/.exec(file)![1]);
    expect(file.slice(table, table + 4)).toBe("xref");
    const starts = [...file.slice(table).matchAll(/^(\d{10}) 00000 n/gm)].map((match) => Number(match[1]));
    expect(starts).toHaveLength(7);
    starts.forEach((start, index) => expect(file.slice(start).startsWith(`${index + 1} 0 obj`)).toBe(true));
  });
});
