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
});

const uuidSchema = z.string().uuid();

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

  const { message, sessionId, documentId } = validation.data;

  try {
    // Confirm that the requested session belongs to this user.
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

    // Load previous messages for this session.
    let history: ChatHistoryItem[] = [];

    if (sessionId) {
      const historyResult = await pool.query(
        `SELECT role, content
         FROM chat_messages
         WHERE session_id = $1 AND user_id = $2
         ORDER BY created_at DESC
         LIMIT 10`,
        [sessionId, userId]
      );

      history = historyResult.rows
        .reverse()
        .map((row) => ({
          role: row.role as "user" | "assistant",
          content: row.content as string,
        }));
    }

    // Generate a query embedding.
    const queryEmbeddings = await generateEmbeddings(
      [message],
      "RETRIEVAL_QUERY"
    );

    const queryVector = `[${queryEmbeddings[0].join(",")}]`;

    // Retrieve relevant chunks belonging only to this user.
    const searchResult = await pool.query(
      `SELECT
        c.id AS chunk_id,
        c.document_id,
        c.page_number,
        c.content,
        d.original_name,
        (c.embedding <=> $2::vector) AS distance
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

    const sources: ChatSource[] = searchResult.rows.map(
      (row, index) => ({
        sourceId: `S${index + 1}`,
        documentId: row.document_id,
        documentName: row.original_name,
        pageNumber: row.page_number,
        chunkId: row.chunk_id,
        content: row.content,
      })
    );

    // Generate an answer grounded in the retrieved sources.
    const answer = await generateChatAnswer(
      message,
      sources,
      history
    );

    const client = await pool.connect();

    let finalSessionId = sessionId;

    try {
      await client.query("BEGIN");

      // Create a new chat session when needed.
      if (!finalSessionId) {
        const sessionResult = await client.query(
          `INSERT INTO chat_sessions (user_id, title)
           VALUES ($1, $2)
           RETURNING id`,
          [userId, message.slice(0, 70)]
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

      // Save the user's message.
      const userMessageResult = await client.query(
        `INSERT INTO chat_messages (
          session_id,
          user_id,
          role,
          content
        )
        VALUES ($1, $2, 'user', $3)
        RETURNING id, role, content, created_at`,
        [finalSessionId, userId, message]
      );

      // Save the assistant response and citations.
      const assistantMessageResult = await client.query(
        `INSERT INTO chat_messages (
          session_id,
          user_id,
          role,
          content,
          citations
        )
        VALUES ($1, $2, 'assistant', $3, $4::jsonb)
        RETURNING id, role, content, citations, created_at`,
        [
          finalSessionId,
          userId,
          answer,
          JSON.stringify(
            sources.map((source) => ({
              sourceId: source.sourceId,
              documentId: source.documentId,
              documentName: source.documentName,
              pageNumber: source.pageNumber,
              chunkId: source.chunkId,
            }))
          ),
        ]
      );

      await client.query("COMMIT");

      res.status(200).json({
        success: true,
        sessionId: finalSessionId,
        userMessage: userMessageResult.rows[0],
        assistantMessage: assistantMessageResult.rows[0],
        sources: sources.map((source) => ({
          sourceId: source.sourceId,
          documentId: source.documentId,
          documentName: source.documentName,
          pageNumber: source.pageNumber,
          chunkId: source.chunkId,
        })),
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
      `SELECT
        id,
        title,
        created_at,
        updated_at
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