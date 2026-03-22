# weixin-claudecode

WeChat bot powered by [Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk). Receives messages via WeChat iLink Bot API, processes them with Claude, and sends replies back.

## Setup

```bash
npm install
cp .env.example .env
```

Edit `.env` with your credentials:

```env
ANTHROPIC_API_KEY=sk-ant-xxx
ANTHROPIC_BASE_URL=https://api.anthropic.com
ANTHROPIC_DEFAULT_SONNET_MODEL=claude-sonnet-4-20250514
CLAUDE_MODEL=sonnet
CLAUDE_SYSTEM_PROMPT=You are a helpful assistant.
```

## Usage

```bash
# First run: scan QR code with WeChat to login
node bot.mjs --login

# Subsequent runs: auto-loads saved token
node bot.mjs
```

## Commands

- `/clear` — Reset conversation history for current user

## Project Structure

```
bot.mjs            # Entry point + main loop
lib/
  wechat.mjs       # iLink Bot API (login, polling, messaging)
  claude.mjs       # Claude Agent SDK wrapper
  store.mjs        # Token persistence + session management
```
