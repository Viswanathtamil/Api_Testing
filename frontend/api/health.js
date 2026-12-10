// Temporary checker: shows which settings are missing and whether TiDB connects.
// It never shows any values. Delete this file once sign-up works.
import { db } from "../lib/db.js";

export async function GET() {
  const names = ["DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME", "JWT_SECRET"];
  const missing = names.filter((name) => !process.env[name]);
  try {
    await db.query("SELECT 1 FROM app_users LIMIT 1");
    return Response.json({ missing, database: "connected" });
  } catch (err) {
    return Response.json({ missing, database: "failed", reason: err.code || "UNKNOWN" }, { status: 500 });
  }
}