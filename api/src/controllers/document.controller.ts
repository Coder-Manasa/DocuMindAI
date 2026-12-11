
import { Response } from "express";
import { randomUUID, createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import pool from "../config/database";
import { AuthRequest } from "../middleware/auth.middleware";
import { extractPdfContent } from "../services/pdf.service";
import { generateEmbeddings } from "../services/embedding.service";

const UPLOAD_DIR = path.resolve(__dirname, "../../uploads");
const CHUNK_SIZE = 1000;
const CHUNK_OVERLAP = 150;

interface DocumentChunk {
  pageNumber: number;
  content: string;
}

const createChunks = (
  pages: Array<{
    pageNumber: number;
    text: string;
    tables: string[][][];
  }>
): DocumentChunk[] => {
  const chunks: DocumentChunk[] = [];

  for (const page of pages) {
    const tableContent = page.tables
      .map((table) =>
        table.map((row) => row.join(" | ")).join("\n")
      )
      .join("\n\n");

    const content = [page.text, tableContent]
      .filter(Boolean)
      .join("\n\n")
      .trim();

    if (!content) continue;

    let start = 0;

    while (start < content.length) {
      const end = Math.min(start + CHUNK_SIZE, content.length);
      const chunk = content.slice(start, end).trim();

      if (chunk) {
        chunks.push({
          pageNumber: page.pageNumber,
          content: chunk,
        });
      }

      if (end === content.length) break;

      start = end - CHUNK_OVERLAP;
    }
  }

  return chunks;
};

const isValidPdf = (buffer: Buffer): boolean => {
  return (
    buffer.length > 5 &&
    buffer.subarray(0, 5).toString("ascii") === "%PDF-"
  );
};

const embedChunks = async (
  chunks: DocumentChunk[]
): Promise<number[][]> => {
  return generateEmbeddings(
    chunks.map((chunk) => chunk.content),
    "RETRIEVAL_DOCUMENT"
  );
};

// Upload a new PDF.
export const uploadDocument = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  const userId = req.userId;
  const file = req.file;

  if (!userId) {
    res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
    return;
  }

  if (!file) {
    res.status(400).json({
      success: false,
      message: "Please upload a PDF file.",
    });
    return;
  }

  if (!isValidPdf(file.buffer)) {
    res.status(400).json({
      success: false,
      message: "Invalid PDF file.",
    });
    return;
  }

  let storedPath: string | null = null;
  let client;

  try {
    const extracted = await extractPdfContent(file.buffer);
    const chunks = createChunks(extracted.pages);

    if (chunks.length === 0) {
      res.status(400).json({
        success: false,
        message: "No readable content was found in this PDF.",
      });
      return;
    }

    const embeddings = await embedChunks(chunks);

    const documentId = randomUUID();
    const storedName = `${documentId}.pdf`;

    const checksum = createHash("sha256")
      .update(file.buffer)
      .digest("hex");

    const originalName = file.originalname
      .replace(/[\\/]/g, "_")
      .slice(0, 255);

    await fs.mkdir(UPLOAD_DIR, { recursive: true });

    storedPath = path.join(UPLOAD_DIR, storedName);

    await fs.writeFile(storedPath, file.buffer, {
      flag: "wx",
    });

    client = await pool.connect();

    try {
      await client.query("BEGIN");

      const documentResult = await client.query(
        `INSERT INTO documents (
          id,
          user_id,
          original_name,
          stored_name,
          mime_type,
          file_size,
          checksum,
          status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING id, original_name, file_size, status, created_at`,
        [
          documentId,
          userId,
          originalName,
          storedName,
          "application/pdf",
          file.size,
          checksum,
          "completed",
        ]
      );

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];

        await client.query(
          `INSERT INTO document_chunks (
            document_id,
            user_id,
            chunk_index,
            page_number,
            content,
            embedding
          )
          VALUES ($1, $2, $3, $4, $5, $6::vector)`,
          [
            documentId,
            userId,
            i,
            chunk.pageNumber,
            chunk.content,
            `[${embeddings[i].join(",")}]`,
          ]
        );
      }

      await client.query("COMMIT");

      res.status(201).json({
        success: true,
        message: "Document uploaded and processed successfully.",
        document: documentResult.rows[0],
        extraction: {
          totalPages: extracted.totalPages,
          totalChunks: chunks.length,
        },
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } catch (error) {
    if (storedPath) {
      await fs.unlink(storedPath).catch(() => undefined);
    }

    console.error("Document upload failed:", error);

    res.status(500).json({
      success: false,
      message:
        "Unable to process the document. Please check that the PDF is valid and try again.",
    });
  } finally {
    client?.release();
  }
};

// List documents belonging to the authenticated user.
export const listDocuments = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  const userId = req.userId;

  if (!userId) {
    res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT
        id,
        original_name,
        file_size,
        status,
        version,
        created_at,
        updated_at
      FROM documents
      WHERE user_id = $1
      ORDER BY created_at DESC`,
      [userId]
    );

    res.status(200).json({
      success: true,
      documents: result.rows,
    });
  } catch (error) {
    console.error("Document listing failed:", error);

    res.status(500).json({
      success: false,
      message: "Unable to retrieve documents.",
    });
  }
};

// Delete a document and its associated chunks.
export const deleteDocument = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  const userId = req.userId;
  const documentId = req.params.id;

  if (!userId) {
    res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
    return;
  }

  if (
    typeof documentId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      documentId
    )
  ) {
    res.status(400).json({
      success: false,
      message: "Invalid document ID.",
    });
    return;
  }

  let client;

  try {
    client = await pool.connect();

    await client.query("BEGIN");

    const result = await client.query(
      `DELETE FROM documents
       WHERE id = $1 AND user_id = $2
       RETURNING stored_name`,
      [documentId, userId]
    );

    if (result.rows.length === 0) {
      await client.query("ROLLBACK");

      res.status(404).json({
        success: false,
        message: "Document not found.",
      });
      return;
    }

    await client.query("COMMIT");

    const storedName = result.rows[0].stored_name;
    const storedPath = path.join(
      UPLOAD_DIR,
      path.basename(storedName)
    );

    try {
      await fs.unlink(storedPath);
    } catch (fileError) {
      const errorCode = (fileError as NodeJS.ErrnoException).code;

      if (errorCode !== "ENOENT") {
        console.error("Uploaded file cleanup failed:", fileError);
      }
    }

    res.status(200).json({
      success: true,
      message: "Document and associated chunks deleted successfully.",
    });
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => undefined);

    console.error("Document deletion failed:", error);

    res.status(500).json({
      success: false,
      message: "Unable to delete the document.",
    });
  } finally {
    client?.release();
  }
};

// Replace an existing document with a new PDF.
export const replaceDocument = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  const userId = req.userId;
  const documentId = req.params.id;
  const file = req.file;

  if (!userId) {
    res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
    return;
  }

  if (
    typeof documentId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      documentId
    )
  ) {
    res.status(400).json({
      success: false,
      message: "Invalid document ID.",
    });
    return;
  }

  if (!file) {
    res.status(400).json({
      success: false,
      message: "Please upload a replacement PDF.",
    });
    return;
  }

  if (!isValidPdf(file.buffer)) {
    res.status(400).json({
      success: false,
      message: "Invalid PDF file.",
    });
    return;
  }

  let newFilePath: string | null = null;
  let client;

  try {
    const extracted = await extractPdfContent(file.buffer);
    const chunks = createChunks(extracted.pages);

    if (chunks.length === 0) {
      res.status(400).json({
        success: false,
        message: "No readable content was found in this PDF.",
      });
      return;
    }

    const embeddings = await embedChunks(chunks);

    const newStoredName = `${randomUUID()}.pdf`;

    const checksum = createHash("sha256")
      .update(file.buffer)
      .digest("hex");

    const originalName = file.originalname
      .replace(/[\\/]/g, "_")
      .slice(0, 255);

    await fs.mkdir(UPLOAD_DIR, { recursive: true });

    newFilePath = path.join(UPLOAD_DIR, newStoredName);

    await fs.writeFile(newFilePath, file.buffer, {
      flag: "wx",
    });

    client = await pool.connect();

    await client.query("BEGIN");

    const existingResult = await client.query(
      `SELECT stored_name
       FROM documents
       WHERE id = $1 AND user_id = $2
       FOR UPDATE`,
      [documentId, userId]
    );

    if (existingResult.rows.length === 0) {
      await client.query("ROLLBACK");

      await fs.unlink(newFilePath).catch(() => undefined);
      newFilePath = null;

      res.status(404).json({
        success: false,
        message: "Document not found.",
      });
      return;
    }

    const oldStoredName = existingResult.rows[0].stored_name;

    await client.query(
      `DELETE FROM document_chunks
       WHERE document_id = $1 AND user_id = $2`,
      [documentId, userId]
    );

    const updatedDocument = await client.query(
      `UPDATE documents
       SET original_name = $1,
           stored_name = $2,
           mime_type = $3,
           file_size = $4,
           checksum = $5,
           version = version + 1,
           status = $6,
           updated_at = NOW()
       WHERE id = $7 AND user_id = $8
       RETURNING id, original_name, file_size, version, status, updated_at`,
      [
        originalName,
        newStoredName,
        "application/pdf",
        file.size,
        checksum,
        "completed",
        documentId,
        userId,
      ]
    );

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];

      await client.query(
        `INSERT INTO document_chunks (
          document_id,
          user_id,
          chunk_index,
          page_number,
          content,
          embedding
        )
        VALUES ($1, $2, $3, $4, $5, $6::vector)`,
        [
          documentId,
          userId,
          i,
          chunk.pageNumber,
          chunk.content,
          `[${embeddings[i].join(",")}]`,
        ]
      );
    }

    await client.query("COMMIT");

    newFilePath = null;

    const oldFilePath = path.join(
      UPLOAD_DIR,
      path.basename(oldStoredName)
    );

    await fs.unlink(oldFilePath).catch((error) => {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        console.error("Old document file cleanup failed:", error);
      }
    });

    res.status(200).json({
      success: true,
      message: "Document replaced successfully.",
      document: updatedDocument.rows[0],
      extraction: {
        totalPages: extracted.totalPages,
        totalChunks: chunks.length,
      },
    });
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => undefined);

    if (newFilePath) {
      await fs.unlink(newFilePath).catch(() => undefined);
    }

    console.error("Document replacement failed:", error);

    res.status(500).json({
      success: false,
      message: "Unable to replace the document.",
    });
  } finally {
    client?.release();
  }
};

// View a PDF belonging to the authenticated user.
export const viewDocument = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  const userId = req.userId;
  const documentId = req.params.id;

  if (!userId) {
    res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
    return;
  }

  if (
    typeof documentId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      documentId
    )
  ) {
    res.status(400).json({
      success: false,
      message: "Invalid document ID.",
    });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT stored_name, original_name
       FROM documents
       WHERE id = $1 AND user_id = $2`,
      [documentId, userId]
    );

    if (result.rows.length === 0) {
      res.status(404).json({
        success: false,
        message: "Document not found.",
      });
      return;
    }

    const { stored_name, original_name } = result.rows[0];

    if (
      typeof stored_name !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.pdf$/i.test(
        stored_name
      )
    ) {
      res.status(404).json({
        success: false,
        message: "Document file not found.",
      });
      return;
    }

    const filePath = path.join(UPLOAD_DIR, stored_name);
    const fileBuffer = await fs.readFile(filePath);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename*=UTF-8''${encodeURIComponent(
        String(original_name)
      )}`
    );
    res.setHeader("Content-Length", fileBuffer.length);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    res.status(200).send(fileBuffer);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      res.status(404).json({
        success: false,
        message: "Document file not found.",
      });
      return;
    }

    console.error("Document viewing failed:", error);

    res.status(500).json({
      success: false,
      message: "Unable to open the document.",
    });
  }
};
