import fs from "node:fs";

const TOKEN_FILE = ".weixin-token.json";
const sessions = new Map();

// ─── Token Persistence ──────────────────────────────────────────────────────

export function loadToken(filePath = TOKEN_FILE) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    return null;
  }
}

export function saveToken(filePath = TOKEN_FILE, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
  fs.chmodSync(filePath, 0o600);
}

// ─── Session Management ─────────────────────────────────────────────────────

export function getSession(userId) {
  if (!sessions.has(userId)) {
    sessions.set(userId, { contextToken: "", history: [] });
  }
  return sessions.get(userId);
}

export function updateSession(userId, { contextToken, userMsg, assistantMsg }, maxTurns = 10) {
  const session = getSession(userId);
  if (contextToken) session.contextToken = contextToken;
  if (userMsg) session.history.push({ role: "user", content: userMsg });
  if (assistantMsg) session.history.push({ role: "assistant", content: assistantMsg });
  // Keep last maxTurns rounds (2 messages per round)
  const maxMessages = maxTurns * 2;
  if (session.history.length > maxMessages) {
    session.history = session.history.slice(-maxMessages);
  }
}

export function clearSession(userId) {
  const session = getSession(userId);
  session.history = [];
}
