
import { Router } from "express";
import { authenticateToken } from "../middleware/auth.middleware";
import { uploadPdf } from "../middleware/upload.middleware";
import { uploadRateLimiter } from "../middleware/rate-limit.middleware";

import {
  uploadDocument,
  listDocuments,
  deleteDocument,
  replaceDocument,
} from "../controllers/document.controller";

const router = Router();

router.use(authenticateToken);

router.get("/", listDocuments);

router.post(
  "/upload",
  uploadRateLimiter,
  uploadPdf.single("file"),
  uploadDocument
);

router.put(
  "/:id/replace",
  uploadRateLimiter,
  uploadPdf.single("file"),
  replaceDocument
);

router.delete("/:id", deleteDocument);

export default router;
