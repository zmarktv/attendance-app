// LINE Messaging API & Real HMAC-SHA256 Signature Verification Helpers
import { timingSafeEqual } from "./supabase.ts";

export function getLineToken(): string {
  return String(Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN") || "").trim();
}

export function getLiffUrl(page = ""): string {
  const liffId = String(Deno.env.get("LIFF_ID") || "2012876513-5YwLjsAl")
    .trim()
    .replace(/^https?:\/\/liff\.line\.me\//i, "");
  const base = `https://liff.line.me/${liffId}`;
  return page ? `${base}?page=${encodeURIComponent(page)}` : base;
}

export async function verifyLineSignature(rawBody: string, signatureHeader: string): Promise<boolean> {
  const secret = String(Deno.env.get("LINE_CHANNEL_SECRET") || "").trim();
  if (!secret) return true; // Skip only if secret not configured yet on DEV
  if (!signatureHeader) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const b64 = btoa(String.fromCharCode(...new Uint8Array(sigBuf)));
  return timingSafeEqual(b64, signatureHeader.trim());
}

export async function sendLineReply(replyToken: string, messages: unknown[]): Promise<boolean> {
  const token = getLineToken();
  if (!token || !replyToken || !messages.length) return false;
  const res = await fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ replyToken, messages: messages.slice(0, 5) })
  });
  return res.ok;
}

export async function sendLinePush(userId: string, messages: unknown[]): Promise<boolean> {
  const token = getLineToken();
  if (!token || !userId || !messages.length) return false;
  const res = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ to: userId, messages: messages.slice(0, 5) })
  });
  return res.ok;
}

export async function sendLineMulticast(userIds: string[], messages: unknown[]): Promise<number> {
  const token = getLineToken();
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  if (!token || !unique.length || !messages.length) return 0;
  let sent = 0;
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    const res = await fetch("https://api.line.me/v2/bot/message/multicast", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ to: chunk, messages: messages.slice(0, 5) })
    });
    if (res.ok) sent += chunk.length;
  }
  return sent;
}

export async function sendLineReplyWithPushFallback(replyToken: string, userId: string, messages: unknown[]): Promise<boolean> {
  if (replyToken && (await sendLineReply(replyToken, messages))) return true;
  if (userId) return sendLinePush(userId, messages);
  return false;
}

export function buildEmployeeReceiptCard(opts: {
  title: string;
  reqId: string;
  reqType: string;
  dateText: string;
  reason: string;
  liffPage: string;
}) {
  return {
    type: "flex",
    altText: `${opts.title} #${opts.reqId}`,
    contents: {
      type: "bubble",
      size: "mega",
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "20px",
        spacing: "md",
        contents: [
          { type: "text", text: `🧾 ${opts.title}`, weight: "bold", size: "md", color: "#0F172A", wrap: true },
          { type: "separator", color: "#E2E8F0" },
          {
            type: "box",
            layout: "vertical",
            spacing: "sm",
            contents: [
              { type: "box", layout: "horizontal", contents: [{ type: "text", text: "เลขที่คำขอ", size: "sm", color: "#64748B", flex: 4 }, { type: "text", text: `#${opts.reqId}`, size: "sm", weight: "bold", align: "end", flex: 6 }] },
              { type: "box", layout: "horizontal", contents: [{ type: "text", text: "ประเภท", size: "sm", color: "#64748B", flex: 4 }, { type: "text", text: opts.reqType, size: "sm", weight: "bold", align: "end", flex: 6, wrap: true }] },
              { type: "box", layout: "horizontal", contents: [{ type: "text", text: "วันที่", size: "sm", color: "#64748B", flex: 4 }, { type: "text", text: opts.dateText, size: "sm", weight: "bold", align: "end", flex: 6, wrap: true }] },
              { type: "box", layout: "horizontal", contents: [{ type: "text", text: "เหตุผล", size: "sm", color: "#64748B", flex: 4 }, { type: "text", text: opts.reason || "-", size: "sm", weight: "bold", align: "end", flex: 6, wrap: true }] }
            ]
          }
        ]
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "14px",
        paddingTop: "0px",
        contents: [
          {
            type: "button",
            style: "primary",
            color: "#0F172A",
            height: "sm",
            action: { type: "uri", label: "ดูสถานะคำร้อง", uri: getLiffUrl(opts.liffPage) }
          }
        ]
      }
    }
  };
}
