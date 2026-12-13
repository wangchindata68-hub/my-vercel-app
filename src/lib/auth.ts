import crypto from "crypto";
import { cookies } from "next/headers";

export type UserRole = "admin" | "vet" | "manager" | "accountant" | "member";

export interface SessionUser {
  email: string;
  name: string;
  role: UserRole;
  rawRole: string;
  farm: string;
  exp: number;
}

export const SESSION_COOKIE = "wc_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 วัน

function getSecret(): string {
  return process.env.SESSION_SECRET || process.env.GAS_API_KEY || "wc-beef-fallback-secret";
}

export function createSessionToken(user: Omit<SessionUser, "exp">): string {
  const payload: SessionUser = {
    ...user,
    exp: Date.now() + SESSION_MAX_AGE * 1000,
  };
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", getSecret()).update(data).digest("hex");
  return `${data}.${sig}`;
}

export function verifySessionToken(token?: string): SessionUser | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;

  const expected = crypto.createHmac("sha256", getSecret()).update(data).digest("hex");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as SessionUser;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  return verifySessionToken(token);
}

export function canEditCattle(role: UserRole): boolean {
  return role === "admin" || role === "vet";
}

export function getRoleLabel(role: UserRole): string {
  const labels: Record<UserRole, string> = {
    admin: "ผู้ดูแลระบบ",
    vet: "สัตวบาล / เจ้าหน้าที่",
    manager: "ผู้จัดการ (ดูอย่างเดียว)",
    accountant: "ฝ่ายบัญชี",
    member: "เกษตรกรสมาชิก",
  };
  return labels[role] || role;
}
