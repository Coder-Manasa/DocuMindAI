
import { PDFParse } from "pdf-parse";

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  tables: string[][][];
}

export interface ExtractedPdf {
  totalPages: number;
  pages: ExtractedPage[];
  fullText: string;
}

export const extractPdfContent = async (
  buffer: Buffer
): Promise<ExtractedPdf> => {
  if (!buffer || buffer.length === 0) {
    throw new Error("The uploaded PDF is empty.");
  }

  const parser = new PDFParse({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
  });

  try {
    // Extract text and tables sequentially.
    const textResult = await parser.getText();
    const tableResult = await parser.getTable();

    const pages: ExtractedPage[] = textResult.pages.map((page) => {
      const matchingTablePage = tableResult.pages.find(
        (tablePage) => tablePage.num === page.num
      );

      return {
        pageNumber: page.num,
        text: page.text.trim(),
        tables: matchingTablePage?.tables ?? [],
      };
    });

    const fullText = pages
      .map((page) => {
        const tableText = page.tables
          .map((table) =>
            table.map((row) => row.join(" | ")).join("\n")
          )
          .join("\n\n");

        return [
          `Page ${page.pageNumber}`,
          page.text,
          tableText ? `Tables:\n${tableText}` : "",
        ]
          .filter(Boolean)
          .join("\n");
      })
      .join("\n\n");

    if (!fullText.trim()) {
      throw new Error(
        "No readable text was found in this PDF. Scanned PDFs require OCR."
      );
    }

    return {
      totalPages: textResult.total,
      pages,
      fullText,
    };
  } finally {
    await parser.destroy();
  }
};
