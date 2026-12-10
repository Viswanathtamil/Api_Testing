import mysql from "mysql2/promise";
import jwt from "jsonwebtoken";

export const db = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 4000),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: { minVersion: "TLSv1.2" },
  connectionLimit: 2,
});

export const signedIn = (id, username, status = 200) =>
  Response.json(
    { username, token: jwt.sign({ id, username }, process.env.JWT_SECRET, { expiresIn: "1d" }) },
    { status }
  );

export const fail = (status, message) => Response.json({ message }, { status });