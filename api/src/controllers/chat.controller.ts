
import { Response } from "express";
import { z } from "zod";

import pool from "../config/database";
import { AuthRequest } from "../middleware/auth.middleware";
import { generateEmbeddings } from "../services/embedding.service";
import {
  generateChatAnswer,
  ChatSource,
  ChatHistoryItem,
} from "../services/chat.service";

const chatRequestSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  sessionId: z.string().uuid().optional(),
  documentId: z.string().uuid().optional(),
  regenerate: z.boolean().optional().default(false),
  regenerationStyle: z.enum(["detailed", "simplified", "professional"]).optional(),
});

const uuidSchema = z.string().uuid();

const getSources = async (
  userId: string,
  message: string,
  documentId?: string
): Promise<ChatSource[]> => {
  const queryEmbeddings = await generateEmbeddings(
    [message],
    "RETRIEVAL_QUERY"
  );

  const queryVector = `[${queryEmbeddings[0].join(",")}]`;

  const result = await pool.query(
    `SELECT
      c.id AS chunk_id,
      c.document_id,
      c.page_number,
      c.content,
      d.original_name
    FROM document_chunks c
    INNER JOIN documents d
      ON d.id = c.document_id
     AND d.user_id = c.user_id
    WHERE c.user_id = $1
      AND d.status = 'completed'
      AND c.embedding IS NOT NULL
      AND ($3::uuid IS NULL OR c.document_id = $3)
    ORDER BY c.embedding <=> $2::vector
    LIMIT 6`,
    [userId, queryVector, documentId ?? null]
  );

  return result.rows.map((row, index) => ({
    sourceId: `S${index + 1}`,
    documentId: row.document_id,
    documentName: row.original_name,
    pageNumber: row.page_number,
    chunkId: row.chunk_id,
    content: row.content,
  }));
};

const getCitationData = (sources: ChatSource[]) =>
  sources.map((source) => ({
    sourceId: source.sourceId,
    documentId: source.documentId,
    documentName: source.documentName,
    pageNumber: source.pageNumber,
    chunkId: source.chunkId,
  }));

export const sendMessage = async (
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

  const validation = chatRequestSchema.safeParse(req.body);

  if (!validation.success) {
    res.status(400).json({
      success: false,
      message: "Invalid chat request.",
      errors: validation.error.flatten(),
    });
    return;
  }

  const { message, sessionId, documentId, regenerate, regenerationStyle } = validation.data;

  if (regenerate && !sessionId) {
    res.status(400).json({
      success: false,
      message: "A chat session is required to regenerate an answer.",
    });
    return;
  }

  try {
    let finalMessage = message;
    let history: ChatHistoryItem[] = [];
    let previousAssistantId: string | null = null;

    if (sessionId) {
      const sessionResult = await pool.query(
        `SELECT id
         FROM chat_sessions
         WHERE id = $1 AND user_id = $2`,
        [sessionId, userId]
      );

      if (sessionResult.rows.length === 0) {
        res.status(404).json({
          success: false,
          message: "Chat session not found.",
        });
        return;
      }
    }

    // Regeneration uses the latest saved user question.
    // It does not insert another user message.
    if (regenerate && sessionId) {
      const lastUserResult = await pool.query(
        `SELECT id, content, created_at
         FROM chat_messages
         WHERE session_id = $1
           AND user_id = $2
           AND role = 'user'
         ORDER BY created_at DESC
         LIMIT 1`,
        [sessionId, userId]
      );

      if (lastUserResult.rows.length === 0) {
        res.status(400).json({
          success: false,
          message: "There is no question available to regenerate.",
        });
        return;
      }

      finalMessage = lastUserResult.rows[0].content;

      const historyResult = await pool.query(
        `SELECT role, content
         FROM chat_messages
         WHERE session_id = $1
           AND user_id = $2
           AND created_at < $3
         ORDER BY created_at DESC
         LIMIT 10`,
        [sessionId, userId, lastUserResult.rows[0].created_at]
      );

      history = historyResult.rows.reverse().map((row) => ({
        role: row.role as "user" | "assistant",
        content: row.content as string,
      }));

      const assistantResult = await pool.query(
        `SELECT id
         FROM chat_messages
         WHERE session_id = $1
           AND user_id = $2
           AND role = 'assistant'
         ORDER BY created_at DESC
         LIMIT 1`,
        [sessionId, userId]
      );

      previousAssistantId = assistantResult.rows[0]?.id ?? null;
    } else if (sessionId) {
      const historyResult = await pool.query(
        `SELECT role, content
         FROM chat_messages
         WHERE session_id = $1 AND user_id = $2
         ORDER BY created_at DESC
         LIMIT 10`,
        [sessionId, userId]
      );

      history = historyResult.rows.reverse().map((row) => ({
        role: row.role as "user" | "assistant",
        content: row.content as string,
      }));
    }

    const sources = await getSources(userId, finalMessage, documentId);

    const answerResult = await generateChatAnswer(
      finalMessage,
      sources,
      history,
      regenerate ? regenerationStyle : undefined
    );

    const client = await pool.connect();
    let finalSessionId = sessionId;

    try {
      await client.query("BEGIN");

      if (!finalSessionId) {
        const sessionResult = await client.query(
          `INSERT INTO chat_sessions (user_id, title)
           VALUES ($1, $2)
           RETURNING id`,
          [userId, finalMessage.slice(0, 70)]
        );

        finalSessionId = sessionResult.rows[0].id;
      } else {
        await client.query(
          `UPDATE chat_sessions
           SET updated_at = NOW()
           WHERE id = $1 AND user_id = $2`,
          [finalSessionId, userId]
        );
      }

      let userMessage = null;

      if (!regenerate) {
        const userMessageResult = await client.query(
          `INSERT INTO chat_messages (
            session_id,
            user_id,
            role,
            content
          )
          VALUES ($1, $2, 'user', $3)
          RETURNING id, role, content, created_at`,
          [finalSessionId, userId, finalMessage]
        );

        userMessage = userMessageResult.rows[0];
      }

      const citations = JSON.stringify(getCitationData(sources));
      const followUps = JSON.stringify(answerResult.followUpQuestions ?? []);

      let assistantMessageResult;

      if (regenerate && previousAssistantId) {
        assistantMessageResult = await client.query(
          `UPDATE chat_messages
           SET content = $1,
               citations = $2::jsonb,
               follow_up_questions = $3::jsonb,
               created_at = NOW()
           WHERE id = $4
             AND session_id = $5
             AND user_id = $6
             AND role = 'assistant'
           RETURNING
             id,
             role,
             content,
             citations,
             follow_up_questions AS "followUpQuestions",
             created_at`,
          [
            answerResult.answer,
            citations,
            followUps,
            previousAssistantId,
            finalSessionId,
            userId,
          ]
        );
      } else {
        assistantMessageResult = await client.query(
          `INSERT INTO chat_messages (
            session_id,
            user_id,
            role,
            content,
            citations,
            follow_up_questions
          )
          VALUES ($1, $2, 'assistant', $3, $4::jsonb, $5::jsonb)
          RETURNING
            id,
            role,
            content,
            citations,
            follow_up_questions AS "followUpQuestions",
            created_at`,
          [
            finalSessionId,
            userId,
            answerResult.answer,
            citations,
            followUps,
          ]
        );
      }

      await client.query("COMMIT");

      res.status(200).json({
        success: true,
        sessionId: finalSessionId,
        ...(userMessage ? { userMessage } : {}),
        assistantMessage: assistantMessageResult.rows[0],
        sources: getCitationData(sources),
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Chat request failed:", error);

    res.status(500).json({
      success: false,
      message: "Unable to process your question. Please try again.",
    });
  }
};

// List the authenticated user's chat sessions.
export const listChatSessions = async (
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
      `SELECT id, title, created_at, updated_at
       FROM chat_sessions
       WHERE user_id = $1
       ORDER BY updated_at DESC`,
      [userId]
    );

    res.status(200).json({
      success: true,
      sessions: result.rows,
    });
  } catch (error) {
    console.error("Chat session listing failed:", error);

    res.status(500).json({
      success: false,
      message: "Unable to retrieve chat sessions.",
    });
  }
};

// Retrieve messages from a chat session.
export const getChatMessages = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  const userId = req.userId;
  const sessionId = req.params.sessionId;

  if (!userId) {
    res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
    return;
  }

  if (!uuidSchema.safeParse(sessionId).success) {
    res.status(400).json({
      success: false,
      message: "Invalid chat session ID.",
    });
    return;
  }

  try {
    const sessionResult = await pool.query(
      `SELECT id
       FROM chat_sessions
       WHERE id = $1 AND user_id = $2`,
      [sessionId, userId]
    );

    if (sessionResult.rows.length === 0) {
      res.status(404).json({
        success: false,
        message: "Chat session not found.",
      });
      return;
    }

    const result = await pool.query(
      `SELECT
        id,
        role,
        content,
        citations,
        follow_up_questions AS "followUpQuestions",
        created_at
      FROM chat_messages
      WHERE session_id = $1 AND user_id = $2
      ORDER BY created_at ASC`,
      [sessionId, userId]
    );

    res.status(200).json({
      success: true,
      sessionId,
      messages: result.rows,
    });
  } catch (error) {
    console.error("Chat history retrieval failed:", error);

    res.status(500).json({
      success: false,
      message: "Unable to retrieve chat messages.",
    });
  }
};

