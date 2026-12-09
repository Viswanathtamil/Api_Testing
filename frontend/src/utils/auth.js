/**
 * Checks the login and returns the user's display name.
 *
 * 1) If VITE_LOGIN_API_URL is set in .env, the details are sent to that API and the login
 *    succeeds when the API answers with a 2xx status.
 * 2) Otherwise they are compared with VITE_LOGIN_USER / VITE_LOGIN_PASSWORD from .env.
 *
 * Optional: VITE_LOGIN_WITH_CREDENTIALS=true makes the browser accept and send cookies
 * for the login API (needed when the login endpoint sets a session / CSRF cookie).
 * For a cross-origin API the server must then answer with
 *   Access-Control-Allow-Credentials: true  and a specific Access-Control-Allow-Origin.
 *
 * NOTE: Vite copies .env values into the browser bundle, so option 2 is a convenience for
 * internal tools, not real security. Use option 1 for anything shared.
 */
const env = import.meta.env;

export async function loginRequest(username, password) {
  const user = username.trim();

  if (env.VITE_LOGIN_API_URL) {
    let res;
    try {
      res = await fetch(env.VITE_LOGIN_API_URL, {
        method: "POST",
        // CHANGED: lets the browser store the session cookie the login API sets
        credentials: env.VITE_LOGIN_WITH_CREDENTIALS === "true" ? "include" : "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          [env.VITE_LOGIN_USER_FIELD || "username"]: user,
          [env.VITE_LOGIN_PASSWORD_FIELD || "password"]: password,
        }),
      });
    } catch {
      throw new Error("Could not reach the login service. Check your connection and try again.");
    }
    if (!res.ok) throw new Error("Invalid username or password.");
    return user;
  }

  await new Promise((r) => setTimeout(r, 400));
  if (!env.VITE_LOGIN_USER || !env.VITE_LOGIN_PASSWORD) {
    throw new Error("Login is not set up yet. Add the login settings to the .env file.");
  }
  if (user === env.VITE_LOGIN_USER && password === env.VITE_LOGIN_PASSWORD) return user;
  throw new Error("Invalid username or password.");
}