// LINE Messaging API, Real HMAC-SHA256 Signature Verification & Complete Smart Flex Cards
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
  if (!secret) return true;
  if (!signatureHeader) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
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

export function makeCancelQuickReply(extraItems: unknown[] = []) {
  return {
    items: [
      ...extraItems,
      { type: "action", action: { type: "message", label: "❌ ยกเลิก", text: "ยกเลิก" } }
    ]
  };
}

export function buildUnregisteredGuardCard(title = "กรุณาลงทะเบียนพนักงานก่อนใช้งาน") {
  return {
    type: "flex",
    altText: title,
    contents: {
      type: "bubble",
      size: "mega",
      body: {
        type: "box", layout: "vertical", paddingAll: "20px", spacing: "md",
        contents: [
          { type: "text", text: `🔐 ${title}`, weight: "bold", size: "md", color: "#0F172A", wrap: true },
          { type: "text", text: "กดปุ่มด้านล่างเพื่อผูกบัญชี LINE กับรหัสพนักงานและตั้งรหัส PIN ส่วนตัว", size: "sm", color: "#64748B", wrap: true }
        ]
      },
      footer: {
        type: "box", layout: "vertical", paddingAll: "14px", paddingTop: "0px",
        contents: [{ type: "button", style: "primary", color: "#F4B400", height: "sm", action: { type: "uri", label: "ลงทะเบียน / เปิดระบบพนักงาน", uri: getLiffUrl("") } }]
      }
    }
  };
}

export function buildWfhSmartCard() {
  return {
    type: "flex",
    altText: "เมนู Work From Home (WFH)",
    contents: {
      type: "bubble",
      size: "mega",
      body: {
        type: "box", layout: "vertical", paddingAll: "20px", spacing: "md",
        contents: [
          { type: "text", text: "🏠 Work From Home (WFH)", weight: "bold", size: "md", color: "#0F172A" },
          { type: "text", text: "เลือกรายการที่ต้องการทำได้เลยครับ", size: "xs", color: "#64748B" },
          { type: "button", style: "primary", color: "#15803D", height: "sm", action: { type: "postback", label: "WFH Check-in + Location", data: "action=wfh_checkin_loc", displayText: "WFH Check-in + Location" } },
          { type: "button", style: "secondary", height: "sm", action: { type: "postback", label: "WFH Check-out", data: "action=wfh_checkout", displayText: "WFH Check-out" } },
          { type: "button", style: "secondary", height: "sm", action: { type: "postback", label: "ขออนุญาต WFH", data: "action=wfh_request", displayText: "ขออนุญาต WFH" } },
          { type: "button", style: "link", height: "sm", action: { type: "uri", label: "เปิดหน้าเว็บ WFH", uri: getLiffUrl("wfh") } }
        ]
      }
    }
  };
}

export function buildLeaveRequestSmartCard() {
  return {
    type: "flex",
    altText: "ยื่นคำร้องขอลาหยุด",
    contents: {
      type: "bubble",
      size: "mega",
      body: {
        type: "box", layout: "vertical", paddingAll: "20px", spacing: "md",
        contents: [
          { type: "text", text: "🗓️ Leave Request (ยื่นใบลา)", weight: "bold", size: "md", color: "#0F172A" },
          { type: "text", text: "เลือกประเภทการลาเพื่อเปิดแบบฟอร์มพร้อมตรวจสอบวันลาคงเหลือ", size: "xs", color: "#64748B", wrap: true },
          { type: "button", style: "primary", color: "#0F172A", height: "sm", action: { type: "uri", label: "ลากิจ — Personal Leave", uri: `${getLiffUrl("leave")}&type=${encodeURIComponent("ลากิจ")}` } },
          { type: "button", style: "secondary", height: "sm", action: { type: "uri", label: "ลาป่วย — Sick Leave", uri: `${getLiffUrl("leave")}&type=${encodeURIComponent("ลาป่วย")}` } },
          { type: "button", style: "secondary", height: "sm", action: { type: "uri", label: "ลาพักร้อน — Annual Leave", uri: `${getLiffUrl("leave")}&type=${encodeURIComponent("ลาพักร้อน")}` } }
        ]
      }
    }
  };
}

export function buildCorrectionSmartCard() {
  return {
    type: "flex",
    altText: "แจ้งลืมลงเวลา / ขอแก้ไขข้อมูล",
    contents: {
      type: "bubble",
      size: "mega",
      body: {
        type: "box", layout: "vertical", paddingAll: "20px", spacing: "md",
        contents: [
          { type: "text", text: "🛠️ Attendance Correction", weight: "bold", size: "md", color: "#0F172A" },
          { type: "text", text: "เลือกหัวข้อที่ต้องการแจ้งแก้ไขเวลาทำงาน", size: "xs", color: "#64748B" },
          { type: "button", style: "primary", color: "#15803D", height: "sm", action: { type: "postback", label: "แจ้งลืมเช็กอิน", data: "action=corr_missing_in", displayText: "แจ้งลืมเช็กอิน" } },
          { type: "button", style: "secondary", height: "sm", action: { type: "postback", label: "แจ้งลืมเช็กเอาต์", data: "action=corr_missing_out", displayText: "แจ้งลืมเช็กเอาต์" } },
          { type: "button", style: "secondary", height: "sm", action: { type: "postback", label: "ขอแก้ไขข้อมูลย้อนหลัง", data: "action=corr_edit", displayText: "ขอแก้ไขข้อมูลย้อนหลัง" } },
          { type: "button", style: "link", height: "sm", action: { type: "uri", label: "เปิดหน้าเว็บแจ้งแก้ไขเวลา", uri: getLiffUrl("correction") } }
        ]
      }
    }
  };
}

export function buildMissingCheckinSmartCard() {
  return {
    type: "flex",
    altText: "ลืมเช็กอินหรือเปล่า? — วันนี้เรายังไม่พบข้อมูลการเข้างานของคุณ",
    contents: {
      type: "bubble",
      size: "mega",
      body: {
        type: "box", layout: "vertical", paddingAll: "20px", spacing: "md",
        contents: [
          { type: "text", text: "🕒 ลืมเช็กอินหรือเปล่า?", weight: "bold", size: "md", color: "#0F172A" },
          { type: "text", text: "วันนี้เรายังไม่พบข้อมูลการเข้างานของคุณ กรุณาเลือกรายการด้านล่าง", size: "xs", color: "#64748B", wrap: true },
          { type: "button", style: "primary", color: "#15803D", height: "sm", action: { type: "postback", label: "ลืมเช็กอิน", data: "action=corr_missing_in", displayText: "แจ้งลืมเช็กอิน" } },
          { type: "button", style: "secondary", height: "sm", action: { type: "postback", label: "วันนี้ฉันลา", data: "action=leave_request", displayText: "วันนี้ฉันลา" } },
          { type: "button", style: "secondary", height: "sm", action: { type: "postback", label: "ขอแก้ไขข้อมูล", data: "action=corr_edit", displayText: "ขอแก้ไขข้อมูลย้อนหลัง" } }
        ]
      }
    }
  };
}

export function buildMissingCheckoutSmartCard() {
  return {
    type: "flex",
    altText: "ลืมเช็กเอาต์หรือเปล่า? — วันนี้คุณยังไม่ได้ลงเวลาออกงาน",
    contents: {
      type: "bubble",
      size: "mega",
      body: {
        type: "box", layout: "vertical", paddingAll: "20px", spacing: "md",
        contents: [
          { type: "text", text: "🌙 ลืมเช็กเอาต์หรือเปล่า?", weight: "bold", size: "md", color: "#0F172A" },
          { type: "text", text: "วันนี้คุณเช็กอินแล้วแต่ยังไม่มีเวลาออกงาน กรุณาเลือกดำเนินการ", size: "xs", color: "#64748B", wrap: true },
          { type: "button", style: "primary", color: "#15803D", height: "sm", action: { type: "postback", label: "ลืมเช็กเอาต์", data: "action=corr_missing_out", displayText: "แจ้งลืมเช็กเอาต์" } },
          { type: "button", style: "secondary", height: "sm", action: { type: "postback", label: "ยังทำงานอยู่", data: "action=still_working", displayText: "ยังทำงานอยู่" } },
          { type: "button", style: "secondary", height: "sm", action: { type: "uri", label: "เช็กเอาต์ตอนนี้", uri: getLiffUrl("") } }
        ]
      }
    }
  };
}

export function buildApprovalFlexCard(opts: {
  title: string;
  status: string;
  rows: Array<{ label: string; value: string }>;
  approveData: string;
  rejectData: string;
}) {
  const st = String(opts.status || "Pending").toLowerCase();
  const isPending = st === "pending" || st === "รออนุมัติ" || st === "cancelrequested";
  const badge =
    st === "approved" || st === "อนุมัติ" ? { text: "อนุมัติแล้ว", bg: "#DCFCE7", fg: "#15803D" } :
    st === "rejected" || st === "ไม่อนุมัติ" ? { text: "ไม่อนุมัติ", bg: "#FEE2E2", fg: "#DC2626" } :
    st === "cancelled" || st === "ยกเลิก" ? { text: "ยกเลิกแล้ว", bg: "#F1F5F9", fg: "#64748B" } :
    { text: "รออนุมัติ", bg: "#FEF3C7", fg: "#B45309" };

  return {
    type: "flex",
    altText: `${opts.title} (${badge.text})`,
    contents: {
      type: "bubble",
      size: "giga",
      body: {
        type: "box", layout: "vertical", paddingAll: "20px", spacing: "md",
        contents: [
          {
            type: "box", layout: "horizontal", alignItems: "center",
            contents: [
              { type: "text", text: `📋 ${opts.title}`, weight: "bold", size: "md", color: "#0F172A", flex: 7, wrap: true },
              {
                type: "box", layout: "vertical", backgroundColor: badge.bg, cornerRadius: "14px",
                paddingTop: "4px", paddingBottom: "4px", paddingStart: "10px", paddingEnd: "10px", flex: 0,
                contents: [{ type: "text", text: badge.text, size: "xs", weight: "bold", color: badge.fg, align: "center" }]
              }
            ]
          },
          { type: "separator", color: "#E2E8F0" },
          {
            type: "box", layout: "vertical", spacing: "sm",
            contents: opts.rows.map((r) => ({
              type: "box", layout: "horizontal",
              contents: [
                { type: "text", text: r.label, size: "sm", color: "#64748B", flex: 4 },
                { type: "text", text: r.value || "-", size: "sm", color: "#0F172A", weight: "bold", align: "end", flex: 6, wrap: true }
              ]
            }))
          }
        ]
      },
      footer: isPending ? {
        type: "box", layout: "horizontal", spacing: "md", paddingAll: "14px", paddingTop: "0px",
        contents: [
          { type: "button", style: "primary", color: "#009944", height: "sm", action: { type: "postback", label: "อนุมัติ", data: opts.approveData } },
          { type: "button", style: "secondary", color: "#FEE2E2", height: "sm", action: { type: "postback", label: "ไม่อนุมัติ", data: opts.rejectData } }
        ]
      } : undefined
    }
  };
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
        type: "box", layout: "vertical", paddingAll: "20px", spacing: "md",
        contents: [
          { type: "text", text: `🧾 ${opts.title}`, weight: "bold", size: "md", color: "#0F172A", wrap: true },
          { type: "separator", color: "#E2E8F0" },
          {
            type: "box", layout: "vertical", spacing: "sm",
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
        type: "box", layout: "vertical", paddingAll: "14px", paddingTop: "0px",
        contents: [{ type: "button", style: "primary", color: "#0F172A", height: "sm", action: { type: "uri", label: "ดูสถานะคำร้อง", uri: getLiffUrl(opts.liffPage) } }]
      }
    }
  };
}
