#!/usr/bin/env node
import "dotenv/config";
import { login, getUpdates, sendMessage, extractText } from "./lib/wechat.mjs";
import { askClaude } from "./lib/claude.mjs";
import { loadToken, saveToken, getSession, updateSession, clearSession } from "./lib/store.mjs";

// ─── Config ─────────────────────────────────────────────────────────────────

const config = {
  model: process.env.CLAUDE_MODEL || "sonnet",
  systemPrompt: process.env.CLAUDE_SYSTEM_PROMPT || "",
  maxTurns: parseInt(process.env.CLAUDE_MAX_TURNS || "10"),
  tokenFile: ".weixin-token.json",
};

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const forceLogin = process.argv.includes("--login");

  // 1. Login or load existing token
  let session = !forceLogin ? loadToken(config.tokenFile) : null;

  if (session) {
    console.log(`Token loaded (Bot: ${session.accountId}, saved at ${session.savedAt})`);
    console.log(`To re-login: node bot.mjs --login\n`);
  } else {
    session = await login();
    saveToken(config.tokenFile, session);
  }

  const { token, baseUrl } = session;

  console.log("Long-polling for messages (Ctrl+C to quit)...\n");

  // 2. Message loop
  let cursor = "";

  while (true) {
    try {
      const resp = await getUpdates(baseUrl, token, cursor);
      if (resp.get_updates_buf) cursor = resp.get_updates_buf;

      for (const msg of resp.msgs ?? []) {
        if (msg.message_type !== 1) continue;

        const userId = msg.from_user_id;
        const text = extractText(msg);
        const contextToken = msg.context_token;

        console.log(`[${new Date().toLocaleTimeString()}] ${userId}: ${text}`);

        // /clear resets conversation history
        if (text.trim() === "/clear") {
          clearSession(userId);
          await sendMessage(baseUrl, token, userId, "Conversation cleared", contextToken);
          console.log("  -> conversation cleared\n");
          continue;
        }

        const userSession = getSession(userId);

        // Call Claude
        process.stdout.write("  thinking...");
        const reply = await askClaude({
          userText: text,
          history: userSession.history,
          systemPrompt: config.systemPrompt,
          model: config.model,
        });
        process.stdout.write(" done\n");

        // Update session + send reply
        updateSession(userId, { contextToken, userMsg: text, assistantMsg: reply }, config.maxTurns);
        await sendMessage(baseUrl, token, userId, reply, contextToken);
        console.log(`  -> ${reply.slice(0, 80)}${reply.length > 80 ? "..." : ""}\n`);
      }
    } catch (err) {
      if (err.message?.includes("session timeout") || err.message?.includes("-14")) {
        console.error("Session expired, please re-login: node bot.mjs --login");
        process.exit(1);
      }
      console.error(`Poll error: ${err.message}, retrying in 3s...`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

// Graceful shutdown
process.on("SIGINT", () => { console.log("\nShutting down..."); process.exit(0); });
process.on("SIGTERM", () => process.exit(0));

main().catch((err) => {
  console.error("Fatal:", err.message);
  process.exit(1);
});
