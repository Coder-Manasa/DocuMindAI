
import { Router } from "express";
import { authenticateToken } from "../middleware/auth.middleware";
import { uploadPdf } from "../middleware/upload.middleware";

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
  uploadPdf.single("file"),
  uploadDocument
);

router.put(
  "/:id/replace",
  uploadPdf.single("file"),
  replaceDocument
);

router.delete("/:id", deleteDocument);

export default router;