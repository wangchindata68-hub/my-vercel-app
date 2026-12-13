/**
 * Bridge.gs — สะพานเชื่อมเว็บ Vercel กับตรรกะหลักของระบบโคเนื้อ (Core.gs)
 * วางไฟล์นี้ในโปรเจกต์ Apps Script "WC_Beef_Vercel_API" คู่กับ Core.gs
 *
 * ใช้ตรรกะเดียวกับแอป Apps Script เดิมทุกอย่าง (ตัดสต๊อกน้ำเชื้อตามถัง, ตรวจ RFID,
 * อัปเดตสถานะโคหลังตรวจท้อง, คำนวณอัตราผสมติดตามปีบัญชี ฯลฯ)
 * โดย Vercel ยืนยันตัวตนผู้ใช้แล้วส่ง email มา → ออก token ภายในให้ แล้วเรียกฟังก์ชันเดิม
 * สิทธิ์จึงยังตรวจจากชีต "ผู้งาน" เหมือนแอปเดิม
 *
 * ใน doPost(e) ของ Code.gs ให้เพิ่มบรรทัดนี้ "หลัง" บรรทัดตรวจ API_KEY:
 *   if (body.action === "core") return jsonResponse_(handleCore_(body));
 */

// โมดูลที่หน้าเว็บ Vercel อ่าน/บันทึกได้ผ่านสะพานนี้
const BRIDGE_LIST_MODULES = ['ai', 'semen', 'semen_tx', 'ln2', 'repro_exam', 'sync', 'birth'];
const BRIDGE_SAVE_MODULES = ['ai', 'semen', 'semen_tx', 'ln2', 'repro_exam', 'birth'];

function handleCore_(body) {
  try {
    const email = String(body.email || '').trim();
    if (!email) return { ok: false, error: 'ไม่พบอีเมลผู้ใช้งาน' };
    APP.spreadsheetId = SS_ID; // โปรเจกต์นี้ไม่ได้ผูกกับชีต จึงต้องชี้ไปที่ชีตเดียวกับ Code.gs
    const token = issueToken_(email);
    const a = body.args || {};
    const fn = String(body.fn || '');

    switch (fn) {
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
      case 'semenLots': {
        const u = getCurrentUser_(token); requireStaff_(u);
        return { ok: true, data: availableSemenLots_() };
      }
      case 'config': {
        getCurrentUser_(token);
        return {
          ok: true,
          data: Object.assign(clientConfig_(), {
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
          })
        };
      }
      case 'list': {
        if (BRIDGE_LIST_MODULES.indexOf(a.module) < 0) return { ok: false, error: 'ไม่อนุญาตให้อ่านโมดูล ' + a.module };
        return { ok: true, data: listRecords(a.module, Number(a.limit) || 300, token) };
      }
      case 'save': {
        if (BRIDGE_SAVE_MODULES.indexOf(a.module) < 0) return { ok: false, error: 'ไม่อนุญาตให้บันทึกโมดูล ' + a.module };
        const res = saveRecord(a.module, a.record || {}, token);
        // แจ้งเกิด: จัดประเภทแม่ตามกฎทันที (คลอดแล้ว → แม่พันธุ์/เลี้ยงลูก) ไม่ต้องรอ dailyReproRun ตอนเช้า
        if (a.module === 'birth' && res.record && res.record.cattle_id) {
          try { reclassifyOne_(res.record.cattle_id); } catch (e) { console.log('reclassifyOne_ (birth): ' + e.message); }
        }
        return { ok: true, id: res.id, record: res.record };
      }
      case 'createSync':
        return Object.assign({ ok: true }, createSyncProgram(a, token));
      case 'confirmSync':
        return Object.assign({ ok: true }, confirmSyncStep(a.stepId || '', a.rfid, token, a.note || ''));
      case 'skipSync':
        return Object.assign({ ok: true }, skipSyncStep(a.stepId, a.reason, token, !!a.whole));
      case 'applyGrouping':
        return Object.assign({ ok: true }, applyHerdGrouping(token));
      default:
        return { ok: false, error: 'ไม่รู้จักคำสั่ง: ' + fn };
    }
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err).replace(/^(Save Record Error|List Records Error):\s*/, '') };
  }
}
