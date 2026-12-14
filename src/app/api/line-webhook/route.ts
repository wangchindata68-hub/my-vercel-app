import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

// Webhook ของบอท LINE: ใช้หา ID กลุ่ม/ID ผู้ใช้
// - เชิญบอทเข้ากลุ่ม → บอทตอบ ID กลุ่มให้ทันที
// - พิมพ์ "ไอดี" หรือ "id" ในกลุ่ม/แชต → บอทตอบ ID อีกครั้ง
// ต้องตั้งค่า Environment Variables ใน Vercel: LINE_CHANNEL_SECRET และ LINE_CHANNEL_ACCESS_TOKEN
// (ไม่เก็บค่าใดๆ ลงชีต และไม่ตอบข้อความอื่น)

type LineSource = { type: "user" | "group" | "room"; userId?: string; groupId?: string; roomId?: string };
type LineEvent = { type: string; replyToken?: string; source?: LineSource; message?: { type: string; text?: string } };

const ASK_ID = /^\s*(ไอดี|ไอดีกลุ่ม|id|groupid|group id)\s*$/i;

function validSignature(body: string, signature: string | null, secret: string) {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(body).digest();
  const given = Buffer.from(signature, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function idText(src: LineSource): string {
  if (src.type === "group" && src.groupId)
    return `🆔 ID กลุ่มนี้คือ\n${src.groupId}\n\nคัดลอกไปวางที่ หน้าผู้ดูแลระบบ → ตั้งค่า LINE → ช่อง Group ID`;
  if (src.type === "room" && src.roomId) return `🆔 ID ห้องแชตนี้คือ\n${src.roomId}`;
  return `🆔 LINE User ID ของคุณคือ\n${src.userId || "-"}`;
}

async function reply(token: string, replyToken: string, text: string) {
  await fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ replyToken, messages: [{ type: "text", text }] }),
  });
}

export async function POST(req: NextRequest) {
  const secret = process.env.LINE_CHANNEL_SECRET;
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!secret || !token) return NextResponse.json({ ok: false, error: "not configured" }, { status: 503 });

  const body = await req.text();
  if (!validSignature(body, req.headers.get("x-line-signature"), secret))
    return NextResponse.json({ ok: false }, { status: 401 });

  let events: LineEvent[] = [];
  try { events = (JSON.parse(body).events || []) as LineEvent[]; } catch { /* ปุ่ม Verify ส่ง events ว่าง */ }

  await Promise.all(events.map(async (ev) => {
    if (!ev.replyToken || !ev.source) return;
    const asked = ev.type === "message" && ev.message?.type === "text" && ASK_ID.test(ev.message.text || "");
    if (ev.type === "join" || asked) await reply(token, ev.replyToken, idText(ev.source));
  }));

  return NextResponse.json({ ok: true });
}
