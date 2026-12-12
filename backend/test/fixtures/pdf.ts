/** Builds a minimal valid PDF. Each text run is placed at absolute coordinates, so tables can be laid out in columns. */
export type Run = { x: number; y: number; text: string };

export function buildPdf(pages: Run[][]): Buffer {
  const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 4 + i * 2);

  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  pages.forEach((runs, i) => {
    const stream = runs.map((r) => `BT /F1 11 Tf 1 0 0 1 ${r.x} ${r.y} Tm (${escape(r.text)}) Tj ET`).join("\n");
    objects[pageIds[i]] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[i] + 1} 0 R >>`;
    objects[pageIds[i] + 1] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
  });

  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(body, "latin1");
    body += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefStart = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) body += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

/** Page 1: prose. Page 2: a three-column table. `noticeDays` varies between versions. */
export function contractPdf(noticeDays: number): Buffer {
  return buildPdf([
    [
      { x: 72, y: 720, text: "Master Services Agreement" },
      { x: 72, y: 700, text: "This agreement covers consulting services provided to the client." },
      { x: 72, y: 685, text: "Invoices are payable within thirty days of receipt." }
    ],
    [
      { x: 72, y: 720, text: "Schedule B - Key Terms" },
      { x: 72, y: 690, text: "Clause" }, { x: 260, y: 690, text: "Term" }, { x: 420, y: 690, text: "Owner" },
      { x: 72, y: 672, text: "Renewal notice period" }, { x: 260, y: 672, text: `${noticeDays} days` }, { x: 420, y: 672, text: "Client" },
      { x: 72, y: 654, text: "Termination fee" }, { x: 260, y: 654, text: "2500 USD" }, { x: 420, y: 654, text: "Vendor" }
    ]
  ]);
}
