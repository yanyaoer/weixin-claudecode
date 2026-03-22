import { query } from "@anthropic-ai/claude-agent-sdk";

/**
 * Call Claude Agent SDK with multi-turn conversation support.
 * @param {Object} opts
 * @param {string} opts.userText - Current user message
 * @param {Array} opts.history - Conversation history [{role, content}]
 * @param {string} opts.systemPrompt - System prompt
 * @param {string} opts.model - Model name
 */
export async function askClaude({ userText, history = [], systemPrompt, model = "sonnet" }) {
  // Build full prompt from history + current message
  const fullPrompt = buildPrompt(history, userText, systemPrompt);

  async function* messages() {
    yield {
      type: "user",
      session_id: "",
      parent_tool_use_id: null,
      message: { role: "user", content: fullPrompt },
    };
  }

  let result = "";
  for await (const msg of query({
    prompt: messages(),
    options: {
      model,
      baseTools: [{ preset: "default" }],
      deniedTools: ["AskUserQuestion"],
      cwd: process.cwd(),
      env: process.env,
      abortController: new AbortController(),
    },
  })) {
    if (msg.type === "result") {
      result = msg.result ?? "";
    }
  }
  return result || "(no response)";
}

function buildPrompt(history, userText, systemPrompt) {
  const parts = [];

  if (systemPrompt) {
    parts.push(`[System] ${systemPrompt}\n`);
  }

  if (history.length > 0) {
    parts.push("[Conversation History]");
    for (const msg of history) {
      const label = msg.role === "user" ? "User" : "Assistant";
      parts.push(`${label}: ${msg.content}`);
    }
    parts.push("");
  }

  parts.push(`User: ${userText}`);
  return parts.join("\n");
}
