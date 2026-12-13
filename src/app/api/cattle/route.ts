import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action") || "cattle";
  const id = searchParams.get("id") || "";

  const gasUrl = process.env.GAS_API_URL;
  const gasKey = process.env.GAS_API_KEY;

  if (!gasUrl || !gasKey) {
    return NextResponse.json(
      { ok: false, error: "ยังไม่ได้ตั้งค่า GAS_API_URL หรือ GAS_API_KEY" },
      { status: 500 }
    );
  }

  const targetUrl = `${gasUrl}?action=${encodeURIComponent(action)}&key=${encodeURIComponent(gasKey)}&id=${encodeURIComponent(id)}`;
  const res = await fetch(targetUrl, { cache: "no-store" });
  const data = await res.json();

  return NextResponse.json(data);
}

export async function POST(request: NextRequest) {
  const body = await request.json();
  const gasUrl = process.env.GAS_API_URL;
  const gasKey = process.env.GAS_API_KEY;

  if (!gasUrl || !gasKey) {
    return NextResponse.json(
      { ok: false, error: "ยังไม่ได้ตั้งค่า GAS_API_URL หรือ GAS_API_KEY" },
      { status: 500 }
    );
  }

  const res = await fetch(gasUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      key: gasKey,
      action: body.action || "addCattle",
      data: body.data,
    }),
  });

  const result = await res.json();
  return NextResponse.json(result);
}