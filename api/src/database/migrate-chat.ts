
import pool from "../config/database";

const migrate = async (): Promise<void> => {
  try {
    await pool.query(`
      ALTER TABLE chat_messages
      ADD COLUMN IF NOT EXISTS follow_up_questions
      JSONB NOT NULL DEFAULT '[]'::jsonb;
    `);

    console.log("Chat database migration completed successfully.");
  } catch (error) {
    console.error("Chat database migration failed:", error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
};

void migrate();
