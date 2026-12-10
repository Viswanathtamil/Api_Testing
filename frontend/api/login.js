import bcrypt from "bcryptjs";
import { db, signedIn, fail } from "../lib/db.js";

export async function POST(request) {
  const { username, password } = (await request.json().catch(() => null)) ?? {};
  if (typeof username !== "string" || typeof password !== "string")
    return fail(400, "Enter username and password");
  try {
    const [rows] = await db.execute("SELECT * FROM app_users WHERE username = ?", [username.trim()]);
    const user = rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return fail(401, "Wrong username or password");
    return signedIn(user.id, user.username);
  } catch (err) {
    console.error(err);
    return fail(500, "Server error. Please try again.");
  }
}