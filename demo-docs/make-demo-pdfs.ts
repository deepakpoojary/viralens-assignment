/** Generates the PDFs used in the demo video. Run: npx tsx demo-docs/make-demo-pdfs.ts */
import fs from "node:fs";
import path from "node:path";
import { buildPdf, contractPdf, type Run } from "../backend/test/fixtures/pdf";

const dir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));

function leavePolicy(annualDays: number, carryOver: number, effective: string): Buffer {
  const row = (y: number, a: string, b: string, c: string): Run[] => [
    { x: 72, y, text: a }, { x: 260, y, text: b }, { x: 420, y, text: c }
  ];
  return buildPdf([
    [
      { x: 72, y: 720, text: "Employee Leave Policy" },
      { x: 72, y: 700, text: `Effective date: ${effective}.` },
      { x: 72, y: 680, text: "All leave requests must be submitted in the HR portal at least five working days in advance." },
      { x: 72, y: 665, text: "Sick leave longer than two days requires a medical certificate." },
      { x: 72, y: 650, text: `Unused annual leave can be carried over up to ${carryOver} days into the next year.` }
    ],
    [
      { x: 72, y: 720, text: "Table 1 - Leave Entitlements" },
      ...row(690, "Leave type", "Days per year", "Approver"),
      ...row(672, "Annual leave", `${annualDays} days`, "Manager"),
      ...row(654, "Sick leave", "12 days", "HR"),
      ...row(636, "Parental leave", "90 days", "HR"),
      ...row(618, "Bereavement leave", "5 days", "Manager")
    ]
  ]);
}

const out = (rel: string, data: Buffer) => {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  console.log("wrote", file);
};

out("1-first-upload/Leave Policy.pdf", leavePolicy(18, 5, "1 January 2025"));
out("1-first-upload/Vendor Contract.pdf", contractPdf(30));
out("2-new-version/Leave Policy.pdf", leavePolicy(24, 10, "1 January 2026"));
