import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/** Standard PDF fonts only cover WinAnsi; replace anything else. */
export function ansi(s: string | null | undefined): string {
  return (s ?? "")
    .replace(/[→←]/g, "->")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E\n -ÿ–—€]/g, "?");
}

export class PdfWriter {
  doc!: PDFDocument;
  page!: PDFPage;
  font!: PDFFont;
  bold!: PDFFont;
  y = 0;
  readonly margin = 48;
  readonly width = 595.28; // A4
  readonly height = 841.89;
  private footer = "";

  static async create(footer: string) {
    const w = new PdfWriter();
    w.doc = await PDFDocument.create();
    w.font = await w.doc.embedFont(StandardFonts.Helvetica);
    w.bold = await w.doc.embedFont(StandardFonts.HelveticaBold);
    w.footer = footer;
    w.newPage();
    return w;
  }

  newPage() {
    this.page = this.doc.addPage([this.width, this.height]);
    this.y = this.height - this.margin;
    this.page.drawText(ansi(this.footer), { x: this.margin, y: 24, size: 7.5, font: this.font, color: rgb(0.4, 0.4, 0.4) });
  }

  ensure(space: number) {
    if (this.y - space < this.margin + 20) this.newPage();
  }

  text(s: string, opts: { size?: number; bold?: boolean; x?: number; color?: [number, number, number]; gap?: number } = {}) {
    const size = opts.size ?? 10;
    const font = opts.bold ? this.bold : this.font;
    for (const line of this.wrap(ansi(s), font, size, this.width - this.margin - (opts.x ?? this.margin))) {
      this.ensure(size + 4);
      this.page.drawText(line, { x: opts.x ?? this.margin, y: this.y - size, size, font, color: rgb(...(opts.color ?? [0.1, 0.1, 0.1])) });
      this.y -= size + (opts.gap ?? 4);
    }
  }

  /** Row of cells at fixed x positions; `right` aligns numeric columns. */
  row(cells: { text: string; x: number; right?: boolean; width?: number }[], opts: { bold?: boolean; size?: number } = {}) {
    const size = opts.size ?? 9;
    const font = opts.bold ? this.bold : this.font;
    this.ensure(size + 6);
    for (const c of cells) {
      let t = ansi(c.text);
      if (c.width) while (t.length > 1 && font.widthOfTextAtSize(t, size) > c.width) t = t.slice(0, -1);
      const w = font.widthOfTextAtSize(t, size);
      this.page.drawText(t, { x: c.right ? c.x - w : c.x, y: this.y - size, size, font, color: rgb(0.1, 0.1, 0.1) });
    }
    this.y -= size + 6;
  }

  rule() {
    this.ensure(8);
    this.page.drawLine({ start: { x: this.margin, y: this.y - 2 }, end: { x: this.width - this.margin, y: this.y - 2 }, thickness: 0.5, color: rgb(0.75, 0.75, 0.75) });
    this.y -= 8;
  }

  banner(s: string, color: [number, number, number]) {
    this.ensure(26);
    this.page.drawRectangle({ x: this.margin, y: this.y - 20, width: this.width - 2 * this.margin, height: 20, color: rgb(...color), opacity: 0.12 });
    this.page.drawText(ansi(s), { x: this.margin + 6, y: this.y - 14, size: 9, font: this.bold, color: rgb(...color) });
    this.y -= 28;
  }

  space(n = 8) {
    this.y -= n;
  }

  private wrap(s: string, font: PDFFont, size: number, max: number): string[] {
    const out: string[] = [];
    for (const para of s.split("\n")) {
      let line = "";
      for (const word of para.split(" ")) {
        const t = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(t, size) > max && line) {
          out.push(line);
          line = word;
        } else line = t;
      }
      out.push(line);
    }
    return out;
  }

  async bytes() {
    return this.doc.save();
  }
}
