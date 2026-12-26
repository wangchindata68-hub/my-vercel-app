/**
 * Bridge.gs — สะพานเชื่อมเว็บ Vercel กับตรรกะหลักของระบบโคเนื้อ (Core.gs)
 * วางไฟล์นี้ในโปรเจกต์ Apps Script "WC_Beef_Vercel_API" คู่กับ Core.gs
 *
 * ใช้ตรรกะเดียวกับแอป Apps Script เดิม (ตัดสต๊อกน้ำเชื้อตามถัง, ตรวจ RFID, อัปเดตสถานะโค,
 * อัตราผสมติดตามปีบัญชี ฯลฯ) — Vercel ยืนยันตัวตนผู้ใช้แล้วส่ง email มา
 * → ออก token ภายในให้ แล้วเรียกฟังก์ชันเดิม สิทธิ์จึงยังตรวจจากชีต "ผู้ใช้งาน" ด้วย
 *
 * ใน doPost(e) ของ Code.gs ต้องมีบรรทัดนี้ "หลัง" บรรทัดตรวจ API_KEY:
 *   if (body.action === "core") return jsonResponse_(handleCore_(body));
 */

// โมดูลที่หน้าเว็บ Vercel อ่าน/บันทึกได้ผ่านสะพานนี้ (Vercel ตรวจสิทธิ์รายบทบาทอีกชั้น)
const BRIDGE_LIST_MODULES = ['master', 'ai', 'health', 'birth', 'weight', 'cost', 'sale', 'buyback', 'repro_exam', 'sync', 'semen', 'ln2', 'semen_tx',
  'tmr', 'feed_ing', 'feed_qc', 'farmer', 'mou', 'points', 'breed'];
const BRIDGE_SAVE_MODULES = ['master', 'ai', 'health', 'birth', 'weight', 'cost', 'sale', 'buyback', 'repro_exam', 'semen', 'ln2', 'semen_tx',
  'feed_ing', 'feed_qc', 'farmer', 'mou', 'points', 'breed'];
// ช่องต้นทุนในทะเบียนโค: ฝ่ายบัญชีกรอกเอง (กติกาสหกรณ์) — สัตวบาลแก้ไม่ได้, บัญชีแก้ได้เฉพาะช่องเหล่านี้
const BRIDGE_COST_FIELDS = ['ต้นทุนรวม', 'ต้นทุนสะสม', 'ราคาซื้อเข้า'];
const BRIDGE_OUT_TYPES = ['ขายออก', 'ตาย', 'คัดทิ้ง', 'โอนออก'];

function bridgeRole_(raw) {
  const r = String(raw || '').trim().toLowerCase();
  if (r === 'admin' || r === 'ผู้ดูแลระบบ') return 'admin';
  if (r === 'manager' || r === 'ผู้จัดการ') return 'manager';
  if (r === 'accountant' || r === 'บัญชี' || r === 'ฝ่ายบัญชี') return 'accountant';
  if (r === 'member' || r === 'สมาชิก') return 'member';
  return 'vet';
}

// ให้ผู้จัดการ/ฝ่ายบัญชีผ่าน requireStaff_ ของโค้ดหลัก (เฉพาะโปรเจกต์ API — Vercel คุมสิทธิ์เขียนอีกชั้น)
function bridgeExtendRoles_() {
  ['manager', 'ผู้จัดการ', 'accountant', 'บัญชี', 'ฝ่ายบัญชี'].forEach(function (r) { if (STAFF_ROLES.indexOf(r) < 0) STAFF_ROLES.push(r); });
}

function handleCore_(body) {
  try {
    APP.spreadsheetId = SS_ID; // โปรเจกต์นี้ไม่ได้ผูกกับชีต จึงต้องชี้ไปที่ชีตเดียวกับ Code.gs
    bridgeExtendRoles_();
    const a = body.args || {};
    const fn = String(body.fn || '');
    if (fn === 'login') return bridgeLogin_(a.email, a.password);

    const email = String(body.email || '').trim();
    if (!email) return { ok: false, error: 'ไม่พบอีเมลผู้ใช้งาน' };

    // กันบันทึกซ้ำ: รายการจากคิวออฟไลน์ที่เคยส่งถึงแล้วแต่สัญญาณหลุดก่อนได้คำตอบ จะได้ผลเดิมกลับไป
    const uid = BRIDGE_IDEMPOTENT.indexOf(fn) > -1 ? String(a.clientUid || '').trim() : '';
    if (uid) {
      const cache = CacheService.getScriptCache();
      const seen = cache.get('cu_' + uid);
      if (seen) return JSON.parse(seen);
      const res = handleCoreFn_(fn, a, email);
      if (res && res.ok) {
        try { cache.put('cu_' + uid, JSON.stringify(res), 21600); } catch (e) { /* ผลใหญ่เกิน 100KB ไม่จำ */ }
      }
      return res;
    }
    return handleCoreFn_(fn, a, email);
  } catch (err) {
    return { ok: false, error: bridgeErr_(err) };
  }
}

const BRIDGE_IDEMPOTENT = ['save', 'confirmSync', 'skipSync'];

function bridgeErr_(err) {
  return String(err && err.message ? err.message : err).replace(/^(Save Record Error|List Records Error|Initial Data Error):\s*/, '');
}

function handleCoreFn_(fn, a, email) {
  try {
    const token = issueToken_(email);
    const me = getCurrentUser_(token);
    const role = bridgeRole_(me.role);

    switch (fn) {
      case 'me':
        return { ok: true, data: { email: me.email, name: me.name, role: role, rawRole: me.role, farm: me.farm } };
      case 'dashboard':
        return { ok: true, data: getDashboardData(token) };
      case 'repro':
        return { ok: true, data: getReproAnalytics(token) };
      case 'semenHub':
        return { ok: true, data: getSemenHub(token) };
      case 'syncBoard':
        return { ok: true, data: getSyncBoard(token) };
      case 'cattleOptions':
        return { ok: true, data: getCattleOptions(token) };
      case 'semenLots':
        requireStaff_(me);
        return { ok: true, data: availableSemenLots_() };
      case 'config':
        return { ok: true, data: bridgeConfig_() };
      case 'module':
        return { ok: true, data: bridgeModule_(a.module) };
      case 'list': {
        if (BRIDGE_LIST_MODULES.indexOf(a.module) < 0) return { ok: false, error: 'ไม่อนุญาตให้อ่านโมดูล ' + a.module };
        return { ok: true, data: listRecords(a.module, Number(a.limit) || 300, token) };
      }
      case 'save':
        return bridgeSave_(a.module, a.record || {}, token, role);
      case 'profile':
        return { ok: true, data: getCattleProfile(String(a.id || ''), token) };
      case 'pedigree':
        return { ok: true, data: getPedigree(String(a.id || ''), token) };
      case 'feedHub':
        return { ok: true, data: getFeedHub(token) };
      case 'saveTmr': {
        const r = saveTmrFormula(a, token);
        return { ok: true, id: r.id, record: r.record };
      }
      case 'pointBalances':
        return { ok: true, data: getPointBalances(token) };
      case 'createSync':
        return Object.assign({ ok: true }, createSyncProgram(a, token));
      case 'confirmSync':
        return Object.assign({ ok: true }, confirmSyncStep(a.stepId || '', a.rfid, token, a.note || ''));
      case 'skipSync':
        return Object.assign({ ok: true }, skipSyncStep(a.stepId, a.reason, token, !!a.whole));
      case 'applyGrouping':
        return Object.assign({ ok: true }, applyHerdGrouping(token));
      // ---------- ผู้ดูแลระบบ ----------
      case 'users':
        requireAdmin_(token);
        return { ok: true, data: bridgeListUsers_() };
      case 'saveUser':
        requireAdmin_(token);
        return bridgeSaveUser_(a, me);
      case 'settings':
        return { ok: true, data: Object.assign(getSystemSettings(token), { triggers: bridgeTriggers_() }) };
      case 'saveSettings':
        return saveSystemSettings(a, token);
      case 'testLine': {
        const t = testLineNotify(token);
        return t && t.ok ? { ok: true } : { ok: false, error: 'ส่งข้อความ LINE ไม่สำเร็จ — ตรวจ Token / Group ID และดูชีต NOTIFY_LOG' };
      }
      case 'installTriggers':
        requireAdmin_(token);
        return bridgeInstallTriggers_();
      default:
        return { ok: false, error: 'ไม่รู้จักคำสั่ง: ' + fn };
    }
  } catch (err) {
    return { ok: false, error: bridgeErr_(err) };
  }
}

// ---------------------------------------------------------------------------
// ค่าตั้งค่า + โครงสร้างฟอร์มของโมดูล (ฟิลด์/ตัวเลือกจากชีตจริง)
// ---------------------------------------------------------------------------
function bridgeConfig_() {
  return Object.assign(clientConfig_(), {
    tanks: CONFIG.ln2.tanks, fieldTanks: CONFIG.ln2.fieldTanks, allTanks: allSemenTanks_(),
    options: {
      'สภาพมดลูก': OPTION_LISTS['สภาพมดลูก'], 'รังไข่ซ้าย': OPTION_LISTS['รังไข่ซ้าย'], 'รังไข่ขวา': OPTION_LISTS['รังไข่ขวา'],
      'ถุงน้ำรังไข่': OPTION_LISTS['ถุงน้ำรังไข่'], 'ผลตรวจท้องอัลตราซาวด์': OPTION_LISTS['ผลตรวจท้องอัลตราซาวด์'],
      'ประเภทการเบิก': OPTION_LISTS['ประเภทการเบิก'], 'สายพันธุ์พ่อพันธุ์': OPTION_LISTS['สายพันธุ์พ่อพันธุ์'],
      'สถานะล็อต': OPTION_LISTS['สถานะล็อต'],
      'เพศลูกโค': OPTION_LISTS['เพศลูกโค'], 'สภาพแรกเกิด': OPTION_LISTS['สภาพแรกเกิด'],
      'ความยากง่ายในการคลอด': OPTION_LISTS['ความยากง่ายในการคลอด'], 'รกออกปกติหรือไม่': OPTION_LISTS['รกออกปกติหรือไม่'],
      'สุขภาพแม่หลังคลอด': OPTION_LISTS['สุขภาพแม่หลังคลอด'], 'สุขภาพลูกโค': OPTION_LISTS['สุขภาพลูกโค'],
      'สายพันธุ์': breedOptions_() || DEFAULT_BREEDS_
    },
    fiscalYear: fiscalYearRange_(new Date()).label
  });
}

function bridgeModule_(key) {
  const M = MODULES[key];
  if (!M || BRIDGE_LIST_MODULES.indexOf(key) < 0) throw new Error('ไม่พบโมดูล: ' + key);
  return {
    key: M.key, title: M.title, icon: M.icon, primaryKey: M.primaryKey, listColumns: M.listColumns,
    required: M.required || [], noCreate: !!M.noCreate, fields: getFields_(M, {})
  };
}

// ---------------------------------------------------------------------------
// บันทึก: รวมกับค่าเดิมในชีต (ส่งมาเฉพาะช่องที่แก้) + กติกาเพิ่มเติมของเว็บ Vercel
// ---------------------------------------------------------------------------
function bridgeRawRow_(key, id) {
  const M = MODULES[key];
  const sh = getSheet_(M.sheetName); const hdrs = getHeaders_(sh);
  const row = findRowIndex_(sh, M.primaryKey, id);
  if (row < 1) return null;
  const vals = sh.getRange(row, 1, 1, hdrs.length).getValues()[0];
  const o = {}; hdrs.forEach(function (h, i) { o[h] = vals[i]; });
  return o;
}

function bridgeSave_(key, incoming, token, role) {
  if (BRIDGE_SAVE_MODULES.indexOf(key) < 0) return { ok: false, error: 'ไม่อนุญาตให้บันทึกโมดูล ' + key };
  const M = MODULES[key]; const pk = M.primaryKey;
  let rec = Object.assign({}, incoming);
  const old = rec[pk] ? bridgeRawRow_(key, rec[pk]) : null;
  if (rec[pk] && !old) return { ok: false, error: 'ไม่พบรายการ ' + rec[pk] + ' (อาจถูกลบหรือแก้รหัส)' };

  if (key === 'master' && role === 'accountant') {
    // ฝ่ายบัญชีแก้ได้เฉพาะช่องต้นทุนของโคที่มีอยู่แล้ว
    if (!old) return { ok: false, error: 'ฝ่ายบัญชีเพิ่มโคใหม่ไม่ได้ — แก้ได้เฉพาะช่องต้นทุน' };
    const pick = {}; BRIDGE_COST_FIELDS.forEach(function (f) { if (incoming[f] !== undefined) pick[f] = incoming[f]; });
    rec = Object.assign({}, old, pick);
  } else {
    if (old) rec = Object.assign({}, old, rec);
    if (key === 'master' && role === 'vet') {
      // สัตวบาลแก้ช่องต้นทุนไม่ได้ — คงค่าที่บัญชีกรอกไว้
      BRIDGE_COST_FIELDS.forEach(function (f) { if (old) rec[f] = old[f]; else delete rec[f]; });
    }
  }

  if (key === 'sale' && rec.cattle_id && !String(rec['ต้นทุนสะสม'] || '').trim()) {
    const m = getRecords_('master').find(function (x) { return x.cattle_id === rec.cattle_id; });
    if (m && num_(m['ต้นทุนสะสม']) !== null) rec['ต้นทุนสะสม'] = num_(m['ต้นทุนสะสม']); // บัญชียังไม่กรอกต้นทุน → เว้นว่างไว้
  }
  if (key === 'weight') bridgeWeightCalc_(rec);

  const res = saveRecord(key, rec, token);
  const saved = res.record || rec;

  // หลังบันทึก: เชื่อมข้อมูลกลับทะเบียนโค
  try {
    if (key === 'birth' && saved.cattle_id) reclassifyOne_(saved.cattle_id);
    // แก้ใบขายเก่าของโคที่ซื้อคืนมาแล้ว ต้องไม่ทำให้โคกลับไปเป็นขายออก
    if (key === 'sale' && saved.cattle_id && !boughtBackSince_(saved.cattle_id, parseAnyDate_(saved[SALE_DATE_]))) {
      const typed = clean_(saved['ประเภท '] || saved['ประเภท']);
      const cow = getRecords_('master').find(function (x) { return x.cattle_id === saved.cattle_id; });
      const isOut = !!cow && OUT_STATUSES.indexOf(clean_(cow['สถานะ'])) > -1;
      // ระบุประเภทจำหน่ายชัดเจน → ใช้ตามนั้น / ใส่ชนิดโคหรือเว้นว่าง → ขายออก (ไม่ทับสถานะที่ออกจากฝูงแล้ว)
      if (BRIDGE_OUT_TYPES.indexOf(typed) > -1 || !isOut) updateMaster_(saved.cattle_id, { 'สถานะ': saleOutType_(saved) });
    }
    if (key === 'weight' && saved.cattle_id) {
      const latest = getRecords_('weight').filter(function (w) { return w.cattle_id === saved.cattle_id; })
        .map(function (w) { return { w: w, d: parseAnyDate_(w['วันที่ชั่ง']) }; }).filter(function (o) { return o.d; })
        .sort(function (x, y) { return y.d - x.d; })[0];
      if (latest) updateMaster_(saved.cattle_id, { 'น้ำหนักล่าสุด': latest.w['น้ำหนัก'] });
    }
  } catch (e) { console.log('bridgeSave_ after: ' + e.message); }
  return { ok: true, id: res.id, record: saved };
}

function bridgeWeightCalc_(r) {
  const d = parseAnyDate_(r['วันที่ชั่ง']); const kg = num_(r['น้ำหนัก']);
  if (!d || kg === null || !r.cattle_id) return;
  const prev = getRecords_('weight').filter(function (w) { return w.cattle_id === r.cattle_id && w.weight_id !== r.weight_id; })
    .map(function (w) { return { w: w, d: parseAnyDate_(w['วันที่ชั่ง']) }; })
    .filter(function (o) { return o.d && o.d < d && num_(o.w['น้ำหนัก']) !== null; })
    .sort(function (x, y) { return y.d - x.d; })[0];
  if (!prev) { r['น้ำหนักครั้งก่อน'] = ''; r['น้ำหนักเพิ่ม'] = ''; r['จำนวนวันจากการชั่งครั้งก่อน'] = ''; r['น้ำหนักเพิ่มเฉลี่ยต่อวัน'] = ''; return; }
  const pk = num_(prev.w['น้ำหนัก']); const days = Math.round((d - prev.d) / 86400000);
  r['น้ำหนักครั้งก่อน'] = pk; r['น้ำหนักเพิ่ม'] = Math.round((kg - pk) * 10) / 10; r['จำนวนวันจากการชั่งครั้งก่อน'] = days;
  r['น้ำหนักเพิ่มเฉลี่ยต่อวัน'] = days > 0 ? (Math.round((kg - pk) / days * 100) / 100) + ' กก./วัน' : '';
}

// ---------------------------------------------------------------------------
// เข้าสู่ระบบ: ใช้ verifyLogin ของระบบหลัก (แฮชแบบเติม salt)
// + รองรับรหัสที่ Vercel รุ่นแรกแปลงเป็นแฮชแบบไม่เติม salt (แปลงเป็นแบบเติม salt ให้อัตโนมัติ)
// ---------------------------------------------------------------------------
function bridgeSha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { const h = (b < 0 ? b + 256 : b).toString(16); return h.length === 1 ? '0' + h : h; }).join('');
}

function bridgeLogin_(email, password) {
  const em = String(email || '').trim().toLowerCase(); const pw = String(password || '').trim();
  if (!em || !pw) return { ok: false, error: 'กรุณากรอกอีเมลและรหัสผ่าน' };
  try {
    const sh = getUserConfigSheet_(); const data = sh.getDataRange().getValues();
    const h = data[0].map(function (x) { return String(x).trim().toLowerCase(); });
    const ei = h.findIndex(function (x) { return x === 'email' || x === 'อีเมล'; });
    const pi = h.findIndex(function (x) { return x === 'password' || x === 'รหัสผ่าน'; });
    if (ei > -1 && pi > -1) {
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][ei]).trim().toLowerCase() !== em) continue;
        const stored = String(data[i][pi]).trim().toLowerCase();
        if (stored && stored === bridgeSha256_(pw) && stored !== hashPassword_(pw)) {
          const cell = sh.getRange(i + 1, pi + 1); cell.setNumberFormat('@'); cell.setValue(hashPassword_(pw));
        }
        break;
      }
    }
  } catch (e) { console.log('bridgeLogin_ legacy: ' + e.message); }
  const r = verifyLogin(email, password);
  if (!r.success) return { ok: false, error: r.message || 'เข้าสู่ระบบไม่สำเร็จ' };
  const u = r.user || {};
  return { ok: true, user: { email: u.email, name: u.name, role: bridgeRole_(u.role), rawRole: u.role, farm: u.farm || '' } };
}

// ---------------------------------------------------------------------------
// จัดการผู้ใช้ (admin)
// ---------------------------------------------------------------------------
function bridgeUserCols_(sh) {
  const h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x).trim().toLowerCase(); });
  const f = function (names) { return h.findIndex(function (x) { return names.indexOf(x) > -1; }); };
  return { n: h.length, email: f(['email', 'อีเมล']), pass: f(['password', 'รหัสผ่าน']), name: f(['name', 'ชื่อ']), role: f(['role', 'สิทธิ์']),
    status: f(['status', 'สถานะ']), farm: h.findIndex(function (x) { return x.indexOf('ฟาร์ม') > -1 || x.indexOf('สมาชิก') > -1; }) };
}

function bridgeListUsers_() {
  const sh = getUserConfigSheet_(); const c = bridgeUserCols_(sh);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, c.n).getValues().filter(function (r) { return String(r[c.email]).trim(); }).map(function (r) {
    return { email: String(r[c.email]).trim(), name: c.name > -1 ? String(r[c.name] || '') : '', rawRole: c.role > -1 ? String(r[c.role] || '') : '',
      role: bridgeRole_(c.role > -1 ? r[c.role] : ''), status: c.status > -1 ? String(r[c.status] || '') : '', farm: c.farm > -1 ? String(r[c.farm] || '') : '',
      hashed: isHashedPassword_(r[c.pass]) };
  });
}

function bridgeSaveUser_(a, admin) {
  const ROLE_VALUE = { admin: 'admin', vet: 'user', manager: 'manager', accountant: 'accountant', member: 'member' };
  const email = String(a.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) return { ok: false, error: 'อีเมลไม่ถูกต้อง' };
  const role = ROLE_VALUE[a.role]; if (!role) return { ok: false, error: 'กรุณาเลือกบทบาท' };
  const active = a.active === false ? 'Inactive' : 'Active';
  const pw = String(a.password || '');
  if (pw && pw.length < 6) return { ok: false, error: 'รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร' };
  if (role === 'member' && !String(a.farm || '').trim()) return { ok: false, error: 'บัญชีสมาชิกต้องระบุชื่อฟาร์มให้ตรงกับทะเบียนโค' };
  const lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    const sh = getUserConfigSheet_(); const c = bridgeUserCols_(sh);
    const n = sh.getLastRow() - 1;
    const emails = n > 0 ? sh.getRange(2, c.email + 1, n, 1).getValues().map(function (r) { return String(r[0]).trim().toLowerCase(); }) : [];
    const idx = emails.indexOf(email);
    if (idx < 0) {
      if (!pw) return { ok: false, error: 'ผู้ใช้ใหม่ต้องตั้งรหัสผ่าน' };
      const row = new Array(c.n).fill('');
      row[c.email] = email; row[c.pass] = hashPassword_(pw);
      if (c.name > -1) row[c.name] = String(a.name || '').trim();
      if (c.role > -1) row[c.role] = role;
      if (c.status > -1) row[c.status] = active;
      if (c.farm > -1) row[c.farm] = String(a.farm || '').trim();
      sh.appendRow(row);
      sh.getRange(sh.getLastRow(), c.pass + 1).setNumberFormat('@');
      logAction_('ADD_USER', 'ผู้ใช้งาน', email + ' (' + role + ')');
      return { ok: true, created: true };
    }
    if (email === String(admin.email).trim().toLowerCase() && (role !== 'admin' || active !== 'Active'))
      return { ok: false, error: 'ลดสิทธิ์หรือระงับบัญชีตัวเองไม่ได้' };
    const r = idx + 2;
    if (c.name > -1) sh.getRange(r, c.name + 1).setValue(String(a.name || '').trim());
    if (c.role > -1) sh.getRange(r, c.role + 1).setValue(role);
    if (c.status > -1) sh.getRange(r, c.status + 1).setValue(active);
    if (c.farm > -1) sh.getRange(r, c.farm + 1).setValue(String(a.farm || '').trim());
    if (pw) { const cell = sh.getRange(r, c.pass + 1); cell.setNumberFormat('@'); cell.setValue(hashPassword_(pw)); }
    logAction_('UPDATE_USER', 'ผู้ใช้งาน', email + (pw ? ' (ตั้งรหัสใหม่)' : ''));
    return { ok: true, created: false };
  } finally { lock.releaseLock(); }
}

// ---------------------------------------------------------------------------
// ตัวตั้งเวลารายวันของโปรเจกต์นี้ (05:00 จัดประเภทโค + คำนวณคลังน้ำเชื้อ, 07:00 แจ้งเตือน LINE)
// ---------------------------------------------------------------------------
function bridgeTriggers_() {
  try { return ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }); } catch (e) { return []; }
}

// โปรเจกต์ API ไม่ได้ผูกกับชีต จึงต้องชี้ชีตก่อนเรียกงานรายวันของระบบหลัก
function vercelDailyReproRun(e) { APP.spreadsheetId = SS_ID; return dailyReproRun(e); }
function vercelDailyLineAlerts(e) { APP.spreadsheetId = SS_ID; return sendDailyLineAlerts(e); }

const BRIDGE_TRIGGER_FNS = ['vercelDailyReproRun', 'vercelDailyLineAlerts', 'dailyReproRun', 'sendDailyLineAlerts'];

function bridgeInstallTriggers_() {
  ScriptApp.getProjectTriggers().filter(function (t) { return BRIDGE_TRIGGER_FNS.indexOf(t.getHandlerFunction()) > -1; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('vercelDailyReproRun').timeBased().everyDays(1).atHour(5).inTimezone('Asia/Bangkok').create();
  ScriptApp.newTrigger('vercelDailyLineAlerts').timeBased().everyDays(1).atHour(7).inTimezone('Asia/Bangkok').create();
  logAction_('INSTALL_TRIGGERS', 'ตั้งค่าระบบ', 'จัดประเภทโค 05:00, แจ้งเตือน LINE 07:00');
  return { ok: true, triggers: bridgeTriggers_() };
}

/** รันครั้งเดียวจากหน้า Apps Script (เลือกฟังก์ชันนี้แล้วกด ▶ Run) เพื่ออนุญาตสิทธิ์ตั้งเวลา/ส่ง LINE ให้โปรเจกต์ API */
function authorizeBridge() {
  APP.spreadsheetId = SS_ID;
  ScriptApp.getProjectTriggers();
  PropertiesService.getScriptProperties().getKeys();
  try {
    UrlFetchApp.fetch('https://api.line.me/v2/bot/info', { muteHttpExceptions: true });
  } catch (e) {
    // ไม่ซ่อนข้อผิดพลาด: ถ้ายังไม่ได้สิทธิ์ "เชื่อมต่อบริการภายนอก" ต้องเห็นตรงนี้
    throw new Error('ยังไม่ได้สิทธิ์ส่งข้อมูลออกไปที่ LINE (script.external_request) — ลบการเข้าถึงที่ myaccount.google.com/connections แล้ว Run ใหม่ และติ๊กเลือกสิทธิ์ทั้งหมด: ' + e);
  }
  Logger.log('อนุญาตสิทธิ์เรียบร้อย (รวมสิทธิ์ส่ง LINE) — ชีต: ' + ss_().getName());
}
