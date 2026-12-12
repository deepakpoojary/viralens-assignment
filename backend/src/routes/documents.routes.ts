import { Router } from "express";
import multer from "multer";
import { nanoid } from "nanoid";
import { requireAuth } from "../auth";
import { uploadDir } from "../db";
import { deleteDocument, listDocuments, uploadDocument } from "../controllers/documents.controller";

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => cb(null, `${nanoid()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`)
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    cb(null, file.mimetype === "application/pdf" || file.originalname.toLowerCase().endsWith(".pdf"));
  }
});

const router = Router();

router.get("/", requireAuth, listDocuments);
router.post("/upload", requireAuth, upload.single("file"), uploadDocument);
router.delete("/:id", requireAuth, deleteDocument);

export default router; 
