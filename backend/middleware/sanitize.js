// Strips NoSQL-injection-prone keys (starting with "$", or containing ".")
// from the request body — e.g. { email: { $ne: null } } used to bypass a
// findOne({ email }) auth check. Deliberately only touches req.body: in
// Express 5, req.query is a read-only getter with no setter, so packages
// like express-mongo-sanitize that reassign it throw at request time.
function stripDangerousKeys(value) {
  if (Array.isArray(value)) {
    return value.map(stripDangerousKeys);
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith("$") || key.includes(".")) continue;
      clean[key] = stripDangerousKeys(val);
    }
    return clean;
  }
  return value;
}

function sanitizeInPlace(obj) {
  if (!obj || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    for (const item of obj) sanitizeInPlace(item);
    return;
  }
  for (const key of Object.keys(obj)) {
    if (key.startsWith("$") || key.includes(".")) {
      delete obj[key];
    } else if (obj[key] && typeof obj[key] === "object") {
      sanitizeInPlace(obj[key]);
    }
  }
}

export function sanitizeBody(req, res, next) {
  if (req.body && typeof req.body === "object") {
    req.body = stripDangerousKeys(req.body);
  }
  if (req.query && typeof req.query === "object") {
    sanitizeInPlace(req.query);
  }
  next();
}
