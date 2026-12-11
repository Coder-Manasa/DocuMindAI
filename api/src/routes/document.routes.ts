
import { Router } from "express";
import { authenticateToken } from "../middleware/auth.middleware";
import { uploadPdf } from "../middleware/upload.middleware";
import { uploadRateLimiter } from "../middleware/rate-limit.middleware";

import {
  uploadDocument,
  listDocuments,
  deleteDocument,
  replaceDocument,
  viewDocument,
} from "../controllers/document.controller";

const router = Router();

// Protect all document endpoints.
router.use(authenticateToken);

// List documents.
router.get("/", listDocuments);

// View a PDF.
router.get("/:id/view", viewDocument);

// Upload a new PDF.
router.post(
  "/upload",
  uploadRateLimiter,
  uploadPdf.single("file"),
  uploadDocument
);

// Replace an existing PDF.
router.put(
  "/:id/replace",
  uploadRateLimiter,
  uploadPdf.single("file"),
  replaceDocument
);

// Delete a document.
router.delete("/:id", deleteDocument);

export default router;
