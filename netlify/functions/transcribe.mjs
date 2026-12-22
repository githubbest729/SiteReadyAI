/**
 * Netlify Functions mirror of api/transcribe.mjs (single source of truth).
 */
import transcribeHandler from "../../api/transcribe.mjs";

export async function handler(event) {
  let statusCode = 200;
  const headers = {};
  let body = "";
  const req = {
    method: event.httpMethod || "POST",
    headers: event.headers || {},
    body: event.isBase64Encoded && event.body ? Buffer.from(event.body, "base64") : (event.body || ""),
  };
  const res = {
    setHeader(name, value) {
      headers[name] = value;
    },
    get statusCode() {
      return statusCode;
    },
    set statusCode(code) {
      statusCode = code;
    },
    end(chunk) {
      body = chunk ? (Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk)) : "";
    },
  };
  await transcribeHandler(req, res);
  return { statusCode, headers, body };
}
