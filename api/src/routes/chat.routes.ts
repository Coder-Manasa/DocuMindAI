import { Router } from "express";

import { authenticateToken } from "../middleware/auth.middleware";

import {
  sendMessage,
  listChatSessions,
  getChatMessages,
} from "../controllers/chat.controller";

const router = Router();

router.use(authenticateToken);

router.post("/", sendMessage);

router.get("/sessions", listChatSessions);

router.get("/sessions/:sessionId/messages", getChatMessages);

export default router;