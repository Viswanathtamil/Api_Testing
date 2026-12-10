import bcrypt from "bcryptjs";
import { db, signedIn, fail } from "../lib/db.js";

export async function POST(request) {
  const { username, password } = (await request.json().catch(() => null)) ?? {};
  const name = typeof username === "string" ? username.trim() : "";
  if (name.length < 3 || name.length > 100 || typeof password !== "string" || password.length < 8 || password.length > 72)
    return fail(400, "Username needs 3 to 100 characters, password 8 to 72");
  try {
    const [result] = await db.execute(
      "INSERT INTO app_users (username, password_hash) VALUES (?, ?)",
      [name, await bcrypt.hash(password, 12)]
    );
    return signedIn(result.insertId, name, 201);
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") return fail(409, "Username already taken");
    console.error(err);
    return fail(500, "Server error. Please try again.");
  }
}