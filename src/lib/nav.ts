// โครงเมนูของแอป: แถบเมนูหลัก 5 ปุ่ม (มือถือ = ด้านล่าง, คอม = ด้านซ้าย) + เมนูย่อยของแต่ละหมวด
import type { UserRole } from "./auth";

export type Role = UserRole;
const STAFF: Role[] = ["admin", "vet", "manager", "accountant"];
const ALL: Role[] = [...STAFF, "member"];

export interface NavItem {
  title: string;
  subtitle: string;
  href: string;
  icon: string;
  roles: Role[];
  /** ป้ายตัวเลขงานค้าง (นับจากรายการแจ้งเตือนชนิดนี้) */
  badgeKinds?: string[];
}

export interface NavGroup {
  key: string;
  label: string;
  icon: string;
  /** ปุ่มที่ไปหน้าเดียวโดยตรง (ไม่มีเมนูย่อย) */
  href?: string;
  roles: Role[];
  items: NavItem[];
  /** เส้นทางที่ให้ปุ่มนี้ไฮไลต์ */
  match: string[];
}

export const NAV: NavGroup[] = [
  { key: "home", label: "หน้าแรก", icon: "🏠", href: "/", roles: ALL, items: [], match: ["/", "/tasks"] },
  {
    key: "cattle",
    label: "โค",
    icon: "🐂",
    roles: ALL,
    match: ["/hub/cattle", "/cattle", "/m/master", "/m/health", "/m/weight", "/m/sale", "/m/buyback", "/requests"],
    items: [
      { title: "ทะเบียนโค", subtitle: "ค้นหา RFID / ประวัติรายตัว", href: "/cattle", icon: "🐂", roles: ALL },
      { title: "แจ้งเจ้าหน้าที่", subtitle: "ขอผสมเทียม · แจ้งคลอด · แจ้งโคป่วย", href: "/requests", icon: "📩", roles: ["member"] },
      { title: "เรื่องแจ้งจากสมาชิก", subtitle: "ขอผสมเทียม · แจ้งคลอด · แจ้งโคป่วย", href: "/requests", icon: "📩", roles: STAFF },
      { title: "สุขภาพ / วัคซีน", subtitle: "รักษา · ระยะหยุดยา", href: "/m/health", icon: "🩺", roles: STAFF, badgeKinds: ["vaccine", "health"] },
      { title: "น้ำหนัก / BCS", subtitle: "ชั่ง · ADG อัตโนมัติ", href: "/m/weight", icon: "⚖️", roles: STAFF },
      { title: "ขาย / ตัดจำหน่าย", subtitle: "ขาย · ตาย · คัดทิ้ง · โอนออก", href: "/m/sale", icon: "🧾", roles: STAFF },
      { title: "ซื้อคืนจากสมาชิก", subtitle: "โคกลับเข้าฝูงด้วยรหัสเดิม", href: "/m/buyback", icon: "🔁", roles: STAFF },
      { title: "พิมพ์ QR ติดตัวโค", subtitle: "เลือกหลายตัว · ลง A4", href: "/cattle/qr", icon: "🔳", roles: ALL },
    ],
  },
  {
    key: "repro",
    label: "สืบพันธุ์",
    icon: "🧬",
    roles: STAFF,
    match: ["/hub/repro", "/breeding", "/repro", "/birth", "/semen"],
    items: [
      { title: "ผสมเทียม / เหนี่ยวนำ", subtitle: "บันทึกผสม + RFID", href: "/breeding", icon: "🧬", roles: STAFF, badgeKinds: ["heat", "sync"] },
      { title: "ตรวจท้อง", subtitle: "อัลตราซาวด์ / ระบบสืบพันธุ์", href: "/repro", icon: "🔬", roles: STAFF, badgeKinds: ["preg_check", "exam"] },
      { title: "แจ้งเกิด", subtitle: "บันทึกคลอด / ใกล้คลอด", href: "/birth", icon: "🐮", roles: STAFF, badgeKinds: ["calving"] },
      { title: "คลังน้ำเชื้อ / LN2", subtitle: "ถังสนาม / ระดับไนโตรเจน", href: "/semen", icon: "🧊", roles: STAFF, badgeKinds: ["ln2", "semen"] },
    ],
  },
  {
    key: "report",
    label: "รายงาน",
    icon: "📊",
    roles: STAFF,
    match: ["/hub/report", "/dashboard", "/reports"],
    items: [
      { title: "ภาพรวม / อัตราผสมติด", subtitle: "แดชบอร์ด · รอบผสม · คัดกรองฝูง", href: "/dashboard", icon: "📊", roles: STAFF },
      { title: "รายงานทะเบียนโค", subtitle: "กรองประเภท / สถานะ · พิมพ์ PDF · Excel", href: "/reports?module=master", icon: "🐂", roles: STAFF },
      { title: "รายงานการเกิด", subtitle: "ตามช่วงวันที่คลอด", href: "/reports?module=birth", icon: "🐮", roles: STAFF },
      { title: "รายงานการผสมเทียม", subtitle: "ตามช่วงวันที่ผสม / ผลตรวจท้อง", href: "/reports?module=ai", icon: "🧬", roles: STAFF },
      { title: "รายงานสุขภาพ / วัคซีน", subtitle: "ตามช่วงวันที่บันทึก", href: "/reports?module=health", icon: "🩺", roles: STAFF },
      { title: "รายงานอื่นทั้งหมด", subtitle: "ขาย · ต้นทุน · น้ำหนัก · น้ำเชื้อ · อาหาร · เกษตรกร", href: "/reports", icon: "🖨️", roles: STAFF },
    ],
  },
  {
    key: "more",
    label: "เพิ่มเติม",
    icon: "☰",
    roles: ALL,
    match: ["/hub/more", "/feed", "/m/feed_qc", "/m/feed_ing", "/m/cost", "/costs", "/m/farmer", "/m/mou", "/m/points", "/m/breed", "/admin", "/reports"],
    items: [
      { title: "พิมพ์ / ส่งออกรายงาน", subtitle: "ดาวน์โหลด CSV (Excel) · บันทึก PDF", href: "/reports", icon: "🖨️", roles: ALL },
      { title: "สูตรอาหาร TMR", subtitle: "คำนวณ CP / TDN / ต้นทุน", href: "/feed", icon: "🌾", roles: STAFF },
      { title: "QC วัตถุดิบ", subtitle: "ความชื้น / สารพิษเชื้อรา", href: "/m/feed_qc", icon: "🧪", roles: STAFF, badgeKinds: ["qc"] },
      { title: "ต้นทุนรายเดือนตามประเภทโค", subtitle: "กรอกยอดรวม · หารต่อตัวให้", href: "/costs", icon: "🧮", roles: STAFF },
      { title: "ต้นทุนรายตัว", subtitle: "เฉพาะรายการที่เกิดกับโคตัวนั้น", href: "/m/cost", icon: "💰", roles: STAFF },
      { title: "ทะเบียนเกษตรกร", subtitle: "ความยินยอม PDPA", href: "/m/farmer", icon: "👨‍🌾", roles: STAFF },
      { title: "MOU รับซื้อลูกโค", subtitle: "เกรด / ราคารับซื้อ", href: "/m/mou", icon: "🤝", roles: STAFF },
      { title: "แต้มหมุนเวียน", subtitle: "สะสม / แลกแต้ม", href: "/m/points", icon: "♻️", roles: STAFF },
      { title: "ผู้ดูแลระบบ", subtitle: "ผู้ใช้ / LINE / งานอัตโนมัติ", href: "/admin", icon: "⚙️", roles: ["admin"] },
    ],
  },
];

/** ปุ่มบันทึกด่วนบนหน้าแรก ตามบทบาท */
const FARM_QUICK: NavItem[] = [
  { title: "ยิง RFID หาโค", subtitle: "", href: "/cattle", icon: "📡", roles: STAFF },
  { title: "ผสมเทียม", subtitle: "", href: "/breeding", icon: "🧬", roles: STAFF },
  { title: "สุขภาพ / วัคซีน", subtitle: "", href: "/m/health?new=1", icon: "🩺", roles: STAFF },
  { title: "ชั่งน้ำหนัก", subtitle: "", href: "/m/weight?new=1", icon: "⚖️", roles: STAFF },
];

export const QUICK: Record<Role, NavItem[]> = {
  admin: FARM_QUICK,
  vet: FARM_QUICK,
  manager: [
    { title: "ภาพรวม / ผสมติด", subtitle: "", href: "/dashboard", icon: "📊", roles: STAFF },
    { title: "ทะเบียนโค", subtitle: "", href: "/cattle", icon: "🐂", roles: STAFF },
    { title: "ขาย / ตัดจำหน่าย", subtitle: "", href: "/m/sale", icon: "🧾", roles: STAFF },
    { title: "ต้นทุนรายตัว", subtitle: "", href: "/m/cost", icon: "💰", roles: STAFF },
  ],
  accountant: [
    { title: "ต้นทุนรายเดือน", subtitle: "", href: "/costs", icon: "🧮", roles: STAFF },
    { title: "ต้นทุนรายตัว", subtitle: "", href: "/m/cost?new=1", icon: "💰", roles: STAFF },
    { title: "บันทึกขาย", subtitle: "", href: "/m/sale?new=1", icon: "🧾", roles: STAFF },
    { title: "ต้นทุนในทะเบียนโค", subtitle: "", href: "/m/master", icon: "🐂", roles: STAFF },
    { title: "ภาพรวม", subtitle: "", href: "/dashboard", icon: "📊", roles: STAFF },
  ],
  member: [
    { title: "ขอผสมเทียม", subtitle: "", href: "/requests?new=ai", icon: "🧬", roles: ["member"] },
    { title: "แจ้งคลอด", subtitle: "", href: "/requests?new=birth", icon: "🐮", roles: ["member"] },
    { title: "แจ้งโคป่วย", subtitle: "", href: "/requests?new=health", icon: "🩺", roles: ["member"] },
    { title: "เรื่องที่แจ้งไว้", subtitle: "", href: "/requests", icon: "📩", roles: ["member"] },
    { title: "โคของฉัน", subtitle: "", href: "/cattle", icon: "🐂", roles: ["member"] },
    { title: "พิมพ์ QR ติดตัวโค", subtitle: "", href: "/cattle/qr", icon: "🔳", roles: ["member"] },
  ],
};

export function navFor(role: Role): NavGroup[] {
  return NAV.filter((g) => g.roles.includes(role))
    .map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role)) }))
    .filter((g) => g.href || g.items.length > 0);
}

export function activeGroup(path: string): string {
  if (path === "/" || path.startsWith("/tasks")) return "home";
  const p = path.split("?")[0];
  for (const g of NAV) {
    if (g.key === "home") continue;
    if (g.match.some((m) => p === m || p.startsWith(m + "/"))) return g.key;
  }
  return "";
}

export function groupHref(g: NavGroup): string {
  return g.href || `/hub/${g.key}`;
}

/** หน้าที่จะพาไปหลังเข้าสู่ระบบ: กลับหน้าเดิมถ้าบทบาทนั้นมีสิทธิ์ ไม่เช่นนั้นไปหน้าแรก (รับเฉพาะเส้นทางในเว็บนี้) */
export function nextAfterLogin(next: string | null, role: Role): string {
  if (!next || !/^\/(?![/\\])[^\s\\]*$/.test(next)) return "/";
  const path = next.split(/[?#]/)[0];
  if (path === "/login") return "/";
  if (path.startsWith("/hub/")) return navFor(role).some((g) => groupHref(g) === path) ? next : "/";
  const items = NAV.flatMap((g) => g.items).filter((i) => i.href.split("?")[0] === path);
  return items.length === 0 || items.some((i) => i.roles.includes(role)) ? next : "/";
}
