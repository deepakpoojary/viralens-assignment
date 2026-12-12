import { Router } from "express";
import { requireAuth } from "../auth";
import { chat, getChatHistory } from "../controllers/chat.controller";

const router = Router();

router.get("/history", requireAuth, getChatHistory);
router.post("/", requireAuth, chat);

export default router;
