import "dotenv/config";
import express from "express";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import mysql from "mysql2/promise";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const { DB_HOST = "localhost", DB_PORT = 3306, DB_USER, DB_PASSWORD, DB_NAME, JWT_SECRET, PORT = 5000 } = process.env;
if (!DB_USER || !DB_NAME || !JWT_SECRET) throw new Error("Set DB_USER, DB_NAME and JWT_SECRET in backend/.env");

const db = mysql.createPool({
  host: DB_HOST, port: Number(DB_PORT), user: DB_USER, password: DB_PASSWORD, database: DB_NAME,
  // cloud databases such as TiDB require an encrypted connection
  ssl: process.env.DB_SSL === "true" ? { minVersion: "TLSv1.2" } : undefined,
});

await db.query(`CREATE TABLE IF NOT EXISTS app_users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL
)`);

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173" }));
app.use(express.json());
app.set("trust proxy", 1); // read the real visitor IP behind the host's proxy
app.use("/api", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  message: { message: "Too many attempts. Please wait 15 minutes and try again." },
}));

const valid = (u, p) =>
  typeof u === "string" && u.trim().length >= 3 && u.trim().length <= 100 &&
  typeof p === "string" && p.length >= 3 && p.length <= 72;

const sign = (id, username) => ({
  username,
  token: jwt.sign({ id, username }, JWT_SECRET, { expiresIn: "1d" }),
});

app.post("/api/register", async (req, res) => {
  const { username, password } = req.body ?? {};
  if (!valid(username, password))
    return res.status(400).json({ message: "Username needs 3 to 100 characters, password 3 to 72" });
  try {
    const name = username.trim();
    const [result] = await db.execute(
      "INSERT INTO app_users (username, password_hash) VALUES (?, ?)",
      [name, await bcrypt.hash(password, 12)]
    );
    res.status(201).json(sign(result.insertId, name));
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") return res.status(409).json({ message: "Username already taken" });
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

app.post("/api/login", async (req, res) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== "string" || typeof password !== "string")
    return res.status(400).json({ message: "Enter username and password" });
  const [rows] = await db.execute("SELECT * FROM app_users WHERE username = ?", [username.trim()]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash)))
    return res.status(401).json({ message: "Wrong username or password" });
  res.json(sign(user.id, user.username));
});

app.listen(PORT, () => console.log(`Server on http://localhost:${PORT}`));