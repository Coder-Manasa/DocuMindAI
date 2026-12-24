import { del, get, put } from "@vercel/blob";
import { promises as fs } from "fs";
import path from "path";
const UPLOAD_DIR = path.resolve(__dirname, "../../uploads");
const useBlob = () => process.env.VERCEL === "1" || process.env.BLOB_STORAGE === "vercel";
export const storePdf = async (name: string, buffer: Buffer): Promise<string> => {
  if (useBlob()) return (await put(`documents/${name}`, buffer, { access: "private", contentType: "application/pdf", addRandomSuffix: false })).url;
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  await fs.writeFile(path.join(UPLOAD_DIR, name), buffer, { flag: "wx" });
  return name;
};
export const deleteStoredPdf = async (name: string): Promise<void> => {
  if (name.startsWith("https://")) { await del(name, { access: "private" }); return; }
  await fs.unlink(path.join(UPLOAD_DIR, path.basename(name))).catch((e) => {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  });
};
/** Call only after verifying the authenticated user's ownership in SQL. */
export const readStoredPdf = async (name: string): Promise<Buffer | null> => {
  if (name.startsWith("https://")) {
    const result = await get(name, { access: "private" });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    return Buffer.from(await new Response(result.stream).arrayBuffer());
  }
  try { return await fs.readFile(path.join(UPLOAD_DIR, path.basename(name))); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
};
