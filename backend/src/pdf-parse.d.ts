declare module "pdf-parse" {
  export default function pdfParse(
    buffer: Buffer,
    options?: unknown
  ): Promise<{ text: string; numpages: number }>;
}
