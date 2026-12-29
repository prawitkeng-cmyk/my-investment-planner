/**
 * Google Apps Script — Cloud Sync API for My_Investment_Planner
 * วางโค้ดนี้ใน Extensions > Apps Script ของไฟล์ My_Investment_Planner
 * แล้วกด Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone)
 */

const DB_SHEET_NAME = 'AppDatabase';
const SUMMARY_SHEET_NAME = 'สรุปรายการลงทุน';
const MATRIX_SHEET_NAME = 'ตารางสรุปรายเดือน';

function doGet(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let dbSheet = ss.getSheetByName(DB_SHEET_NAME);
    if (!dbSheet) {
      dbSheet = ss.insertSheet(DB_SHEET_NAME);
      dbSheet.getRange('A1:B1').setValues([['JSON_STATE', 'LAST_UPDATED']]);
    }
    const raw = dbSheet.getRange('A2').getValue();
    const state = raw ? JSON.parse(raw) : null;
    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, state: state }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents);
    if (payload.action !== 'save' || !payload.state) {
      throw new Error('Invalid payload');
    }
    const state = payload.state;
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');

    // 1. Update AppDatabase
    let dbSheet = ss.getSheetByName(DB_SHEET_NAME);
    if (!dbSheet) {
      dbSheet = ss.insertSheet(DB_SHEET_NAME);
      dbSheet.getRange('A1:B1').setValues([['JSON_STATE', 'LAST_UPDATED']]);
    }
    dbSheet.getRange('A2:B2').setValues([[JSON.stringify(state), nowStr]]);

    // 2. Sync current month tab (เดือน_YYYY-MM)
    syncMonthSheet_(ss, state, state.currentMonth, nowStr);

    // 3. Sync Monthly Matrix (ตารางสรุปรายเดือน)
    syncMatrixSheet_(ss, state, nowStr);

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, updatedAt: nowStr }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function getAmountForMonth_(state, item, monthKey) {
  const custom = state.amountsByMonth && state.amountsByMonth[monthKey];
  if (custom && custom[String(item.id)] !== undefined) {
    return Number(custom[String(item.id)]) || 0;
  }
  return Number(item.actual || item.target || 0);
}

function syncMonthSheet_(ss, state, monthKey, nowStr) {
  if (!monthKey) return;
  const tabName = 'เดือน_' + monthKey;
  let sheet = ss.getSheetByName(tabName);
  if (!sheet) sheet = ss.insertSheet(tabName);

  const doneMap = (state.doneByMonth && state.doneByMonth[monthKey]) || {};
  const rows = [
    ['บันทึกรายการลงทุนประจำเดือน: ' + monthKey, 'อัปเดตล่าสุด: ' + nowStr],
    ['สถานะ', 'ชื่อสินทรัพย์ / กองทุน / หุ้น', 'หมวดหมู่', 'พอร์ต / โบรคเกอร์', 'สิทธิ์ภาษี', 'เป้าหมาย/เดือน (บาท)', 'แผนลงทุนจริง (บาท)', 'ยอดที่ลงทุนแล้วจริง (บาท)', 'ยอดคงเหลือรอดำเนินการ (บาท)', 'ผลตอบแทนคาดการณ์ (%/ปี)']
  ];

  let sumTarget = 0, sumPlan = 0, sumDone = 0, sumRemain = 0;

  (state.items || []).forEach(function (item) {
    const isDone = !!doneMap[String(item.id)];
    const target = Number(item.target) || 0;
    const plan = Number(item.actual) || 0;
    const invested = isDone ? getAmountForMonth_(state, item, monthKey) : 0;
    const remain = Math.max(0, plan - invested);

    sumTarget += target;
    sumPlan += plan;
    sumDone += invested;
    sumRemain += remain;

    rows.push([
      isDone ? 'ลงทุนแล้ว' : 'รอดำเนินการ',
      item.name,
      item.category,
      item.broker,
      item.taxType || 'none',
      target,
      plan,
      invested,
      remain,
      Number(item.yieldPct) || 0
    ]);
  });

  rows.push(['สรุปยอดประจำเดือน ' + monthKey, '', '', '', '', sumTarget, sumPlan, sumDone, sumRemain, '']);

  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, 10).setValues(
    rows.map(function (r) {
      while (r.length < 10) r.push('');
      return r;
    })
  );
}

function syncMatrixSheet_(ss, state, nowStr) {
  let sheet = ss.getSheetByName(MATRIX_SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(MATRIX_SHEET_NAME);

  const monthSet = {};
  Object.keys(state.doneByMonth || {}).forEach(function (k) { monthSet[k] = true; });
  if (state.currentMonth) monthSet[state.currentMonth] = true;
  const monthKeys = Object.keys(monthSet).sort();

  const header = ['ชื่อสินทรัพย์ / กองทุน / หุ้น', 'หมวดหมู่', 'พอร์ต / โบรคเกอร์', 'แผนลงทุน/เดือน (บาท)']
    .concat(monthKeys)
    .concat(['จำนวนเดือนที่ลงทุน', 'รวมยอดสะสม (บาท)']);

  const totalCols = header.length;
  const rows = [
    ['ตารางบันทึกยอดลงทุนรายเดือนแยกตามสินทรัพย์ (Monthly Investment Matrix)', 'อัปเดตล่าสุด: ' + nowStr],
    header
  ];

  const monthSums = {};
  monthKeys.forEach(function (mk) { monthSums[mk] = 0; });
  let grandTotal = 0;
  let totalPlan = 0;

  (state.items || []).forEach(function (item) {
    let itemMonths = 0;
    let itemSum = 0;
    totalPlan += Number(item.actual) || 0;

    const vals = monthKeys.map(function (mk) {
      const done = !!(state.doneByMonth && state.doneByMonth[mk] && state.doneByMonth[mk][String(item.id)]);
      const amt = done ? getAmountForMonth_(state, item, mk) : 0;
      if (done) itemMonths++;
      itemSum += amt;
      monthSums[mk] += amt;
      return amt;
    });

    grandTotal += itemSum;
    rows.push([item.name, item.category, item.broker, Number(item.actual) || 0].concat(vals).concat([itemMonths, itemSum]));
  });

  const footer = ['รวมยอดลงทุนแต่ละเดือน (บาท)', '', '', totalPlan]
    .concat(monthKeys.map(function (mk) { return monthSums[mk]; }))
    .concat(['', grandTotal]);
  rows.push(footer);

  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, totalCols).setValues(
    rows.map(function (r) {
      while (r.length < totalCols) r.push('');
      return r;
    })
  );
}
