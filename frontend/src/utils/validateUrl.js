/**
 * Validate a URL typed by the user.
 * Returns { valid, warning, message }:
 *   valid   - true when the request may be sent
 *   warning - true when valid but not secure (http://)
 *   message - explanation to show the user
 */
export function validateUrl(input) {
  const value = String(input ?? "").trim();

  // 1. Empty
  if (!value) {
    return { valid: false, warning: false, message: "URL is required." };
  }

  // 2. Has a proper "scheme://" part
  const scheme = value.match(/^([a-z][a-z0-9+.-]*):\/\//i);

  if (scheme) {
    const protocol = scheme[1].toLowerCase();
    if (protocol !== "http" && protocol !== "https") {
      return {
        valid: false,
        warning: false,
        message: `Invalid protocol "${protocol}://". Only http:// and https:// are allowed.`,
      };
    }
  } else if (/^https?[:/]/i.test(value)) {
    // Looks like http/https but is malformed, e.g. "https//example.com" or "http:/example.com"
    return {
      valid: false,
      warning: false,
      message: "Invalid URL. The protocol must be written as https:// or http:// (check the colon and both slashes).",
    };
  } else {
    // No protocol at all, e.g. "example.com"
    return {
      valid: false,
      warning: false,
      message: "Enter a valid URL that starts with https:// (for example https://example.com).",
    };
  }

  // 3. Must parse and have a host name
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { valid: false, warning: false, message: "Invalid URL. Check the address for typing mistakes." };
  }
  if (!parsed.hostname) {
    return { valid: false, warning: false, message: "Invalid URL. The host name is missing." };
  }

  // 4. http is allowed, but not secure
  if (parsed.protocol === "http:") {
    return {
      valid: true,
      warning: true,
      message:
        "Security warning: http:// is not encrypted. Data and tokens can be read on the network. Use https:// when possible.",
    };
  }

  return { valid: true, warning: false, message: "" };
}