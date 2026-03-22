import crypto from "node:crypto";

const DEFAULT_BASE_URL = "https://ilinkai.weixin.qq.com";
const BOT_TYPE = "3";
const CHANNEL_VERSION = "1.0.2";
const IMGCAT = "/Applications/iTerm.app/Contents/Resources/utilities/imgcat";

// ─── HTTP Utilities ─────────────────────────────────────────────────────────

function randomWechatUin() {
  const uint32 = crypto.randomBytes(4).readUInt32BE(0);
  return Buffer.from(String(uint32), "utf-8").toString("base64");
}

function buildHeaders(token, body) {
  const headers = {
    "Content-Type": "application/json",
    AuthorizationType: "ilink_bot_token",
    "X-WECHAT-UIN": randomWechatUin(),
  };
  if (body !== undefined) {
    headers["Content-Length"] = String(Buffer.byteLength(JSON.stringify(body), "utf-8"));
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function apiGet(baseUrl, path) {
  const url = `${baseUrl.replace(/\/$/, "")}/${path}`;
  const res = await fetch(url);
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`);
  return JSON.parse(text);
}

async function apiPost(baseUrl, endpoint, body, token, timeoutMs = 15_000) {
  const url = `${baseUrl.replace(/\/$/, "")}/${endpoint}`;
  const payload = { ...body, base_info: { channel_version: CHANNEL_VERSION } };
  const bodyStr = JSON.stringify(payload);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: buildHeaders(token, payload),
      body: bodyStr,
      signal: controller.signal,
    });
    clearTimeout(timer);
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`);
    return JSON.parse(text);
  } catch (err) {
    clearTimeout(timer);
    if (err.name === "AbortError") return null;
    throw err;
  }
}

// ─── QR Code Rendering ──────────────────────────────────────────────────────

async function renderQR(url) {
  try {
    const { default: QRCode } = await import("qrcode");
    const { spawnSync } = await import("node:child_process");
    const { writeFileSync, unlinkSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");

    const tmp = join(tmpdir(), `weixin-qr-${Date.now()}.png`);
    await QRCode.toFile(tmp, url, { width: 360, margin: 2 });

    const result = spawnSync(IMGCAT, [tmp], { stdio: ["ignore", "inherit", "ignore"] });
    unlinkSync(tmp);

    if (result.status !== 0) throw new Error("imgcat failed");
    console.log();
  } catch {
    try {
      const { default: qrterm } = await import("qrcode-terminal");
      await new Promise((resolve) => {
        qrterm.generate(url, { small: true }, (qr) => { console.log(qr); resolve(); });
      });
    } catch {
      console.log("  QR URL:", url, "\n");
    }
  }
}

// ─── Login Flow ─────────────────────────────────────────────────────────────

export async function login(baseUrl = DEFAULT_BASE_URL, botType = BOT_TYPE) {
  console.log("\nStarting WeChat QR login...\n");

  const qrResp = await apiGet(baseUrl, `ilink/bot/get_bot_qrcode?bot_type=${botType}`);
  let currentQrcode = qrResp.qrcode;
  const qrcodeUrl = qrResp.qrcode_img_content;

  console.log("Scan the QR code with WeChat:\n");
  await renderQR(qrcodeUrl);

  console.log("Waiting for scan...");
  const deadline = Date.now() + 5 * 60_000;
  let refreshCount = 0;

  while (Date.now() < deadline) {
    const statusResp = await apiGet(
      baseUrl,
      `ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(currentQrcode)}`,
    );

    switch (statusResp.status) {
      case "wait":
        process.stdout.write(".");
        break;
      case "scaned":
        process.stdout.write("\nScanned, please confirm on WeChat...\n");
        break;
      case "expired": {
        refreshCount++;
        if (refreshCount > 3) throw new Error("QR code expired too many times, please restart");
        console.log(`\nQR code expired, refreshing (${refreshCount}/3)...`);
        const newQr = await apiGet(baseUrl, `ilink/bot/get_bot_qrcode?bot_type=${botType}`);
        currentQrcode = newQr.qrcode;
        await renderQR(newQr.qrcode_img_content);
        break;
      }
      case "confirmed": {
        console.log("\nLogin successful!\n");
        const tokenData = {
          token: statusResp.bot_token,
          baseUrl: statusResp.baseurl || baseUrl,
          accountId: statusResp.ilink_bot_id,
          userId: statusResp.ilink_user_id,
          savedAt: new Date().toISOString(),
        };
        console.log(`  Bot ID  : ${tokenData.accountId}`);
        console.log(`  Base URL: ${tokenData.baseUrl}\n`);
        return tokenData;
      }
    }

    await new Promise((r) => setTimeout(r, 1000));
  }

  throw new Error("Login timed out");
}

// ─── Messaging ──────────────────────────────────────────────────────────────

export async function getUpdates(baseUrl, token, getUpdatesBuf) {
  const resp = await apiPost(
    baseUrl,
    "ilink/bot/getupdates",
    { get_updates_buf: getUpdatesBuf ?? "" },
    token,
    38_000,
  );
  return resp ?? { ret: 0, msgs: [], get_updates_buf: getUpdatesBuf };
}

export async function sendMessage(baseUrl, token, toUserId, text, contextToken) {
  const clientId = `bot-${crypto.randomUUID()}`;
  await apiPost(
    baseUrl,
    "ilink/bot/sendmessage",
    {
      msg: {
        from_user_id: "",
        to_user_id: toUserId,
        client_id: clientId,
        message_type: 2,
        message_state: 2,
        context_token: contextToken,
        item_list: [{ type: 1, text_item: { text } }],
      },
    },
    token,
  );
  return clientId;
}

export function extractText(msg) {
  for (const item of msg.item_list ?? []) {
    if (item.type === 1 && item.text_item?.text) return item.text_item.text;
    if (item.type === 3 && item.voice_item?.text) return `[Voice] ${item.voice_item.text}`;
    if (item.type === 2) return "[Image]";
    if (item.type === 4) return `[File] ${item.file_item?.file_name ?? ""}`;
    if (item.type === 5) return "[Video]";
  }
  return "[Empty]";
}
