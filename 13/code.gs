const TIME_ZONE = 'Asia/Taipei';
const NOTIFICATION_EMAIL = 'drhermail@gmail.com';
const SPREADSHEET_PROPERTY = 'RESERVATION_SPREADSHEET_ID';
const SHEET_NAME = '預約總表';
const VALID_SLOTS = [
  '09:00', '10:00', '11:00', '12:00', '13:00', '14:00',
  '15:00', '16:00', '17:00', '18:00', '19:00', '20:00'
];

function doGet(e) {
  const action = e && e.parameter && e.parameter.action;
  try {
    if (!action) {
      const template = HtmlService.createTemplateFromFile('index');
      template.GAS_EXEC_URL = ScriptApp.getService().getUrl();
      return template.evaluate()
        .setTitle('成大南工升學輔導預約系統')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    }

    if (action === 'availability') {
      return jsonOutput_({
        ok: true,
        booked: getAvailability_(e.parameter.weekStart)
      });
    }

    throw httpError_('不支援的操作。');
  } catch (error) {
    return jsonError_(error);
  }
}

function doPost(e) {
  try {
    const payload = JSON.parse(e && e.postData && e.postData.contents ? e.postData.contents : '{}');
    if (payload.action === 'admin') {
      assertAdmin_(payload.key);
      return jsonOutput_({ ok: true, ...getAdminSummary_() });
    }
    if (payload.action !== 'reserve') throw httpError_('不支援的操作。');

    const booking = validateBooking_(payload);
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) throw httpError_('系統忙碌中，請稍後再試。');

    let record;
    try {
      record = createBooking_(booking);
    } finally {
      lock.releaseLock();
    }

    const emailStatus = sendNotifications_(record);
    updateEmailStatus_(
      record.id,
      `管理者通知${emailStatus.adminSent ? '已送出' : '送出失敗'}；預約者確認信${emailStatus.userSent ? '已送出' : '送出失敗'}`
    );

    return jsonOutput_({
      ok: true,
      id: record.id,
      adminNotificationSent: emailStatus.adminSent,
      userConfirmationSent: emailStatus.userSent
    });
  } catch (error) {
    return jsonError_(error);
  }
}

function setupReservationSystem() {
  let spreadsheetId = PropertiesService.getScriptProperties().getProperty(SPREADSHEET_PROPERTY);
  let spreadsheet;

  if (spreadsheetId) {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } else {
    spreadsheet = SpreadsheetApp.create('成大南工升學輔導預約系統資料');
    PropertiesService.getScriptProperties().setProperty(SPREADSHEET_PROPERTY, spreadsheet.getId());
  }

  const sheet = getOrCreateSheet_(spreadsheet);
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ADMIN_PASSWORD')) {
    throw new Error('請先到專案設定 → Script Properties 新增 ADMIN_PASSWORD，再重新執行 setupReservationSystem。');
  }

  return spreadsheet.getUrl();
}

function ensureSheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty(SPREADSHEET_PROPERTY);
  if (!spreadsheetId) {
    throw httpError_('預約系統尚未初始化，請先執行 setupReservationSystem。');
  }
  return getOrCreateSheet_(SpreadsheetApp.openById(spreadsheetId));
}

function getOrCreateSheet_(spreadsheet) {
  let sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SHEET_NAME);
    sheet.appendRow(['預約編號', '建立時間', '聯絡人姓名', 'LINE 聯絡方式', '日期', '時段', '通知狀態', '學校', '科系', 'Email']);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, 10).setFontWeight('bold').setBackground('#e8eefc');
    sheet.autoResizeColumns(1, 10);
  } else if (sheet.getRange(1, 8).getValue() !== '學校') {
    sheet.getRange(1, 8, 1, 3).setValues([['學校', '科系', 'Email']]);
    sheet.getRange(1, 8, 1, 3).setFontWeight('bold').setBackground('#e8eefc');
    sheet.autoResizeColumns(8, 3);
  }
  const contactHeader = sheet.getRange(1, 4);
  if (contactHeader.getValue() === '聯絡電話' || contactHeader.getValue() === '手機') {
    contactHeader.setValue('LINE 聯絡方式');
  }
  return sheet;
}

function validateBooking_(payload) {
  const school = String(payload.school || '').trim();
  const department = String(payload.department || '').trim();
  const name = String(payload.name || '').trim();
  const phone = String(payload.phone || '').trim();
  const email = String(payload.email || '').trim();
  const date = String(payload.date || '').trim();
  const slot = String(payload.slot || '').trim();

  if (!school || school.length > 80) throw httpError_('學校格式不正確。');
  if (!department || department.length > 80) throw httpError_('科系格式不正確。');
  if (!name || name.length > 30) throw httpError_('姓名格式不正確。');
  if (!phone || phone.length > 50) throw httpError_('請輸入 LINE ID 或可加 LINE 的手機號碼。');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError_('Email 格式不正確。');
  if (!isDateKey_(date)) throw httpError_('預約日期格式不正確。');
  if (!VALID_SLOTS.includes(slot)) throw httpError_('預約時段不正確。');

  const today = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd');
  if (date < today) throw httpError_('不能預約過去的日期。');

  return {
    school: school,
    department: department,
    name: name,
    phone: phone,
    email: email,
    date: date,
    slot: slot
  };
}

function getAvailability_(weekStart) {
  if (!isDateKey_(weekStart)) throw httpError_('週次日期格式不正確。');
  const weekEnd = addDateKey_(weekStart, 6);
  const sheet = ensureSheet_();
  const timeZone = sheet.getParent().getSpreadsheetTimeZone();
  const values = sheet.getDataRange().getValues().slice(1);
  const booked = {};

  values.forEach((row) => {
    const date = asSheetDateKey_(row[4], timeZone);
    const slot = asSlot_(row[5], timeZone);
    if (date >= weekStart && date <= weekEnd && VALID_SLOTS.includes(slot)) {
      booked[`${date}|${slot}`] = true;
    }
  });
  return booked;
}

function createBooking_(booking) {
  const sheet = ensureSheet_();
  const timeZone = sheet.getParent().getSpreadsheetTimeZone();
  const values = sheet.getDataRange().getValues();

  for (let index = 1; index < values.length; index += 1) {
    if (asSheetDateKey_(values[index][4], timeZone) === booking.date && asSlot_(values[index][5], timeZone) === booking.slot) {
      throw httpError_('這個時段剛剛已被預約，請重新選擇。');
    }
  }

  const record = {
    id: Utilities.getUuid(),
    createdAt: Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd HH:mm:ss'),
    school: booking.school,
    department: booking.department,
    name: booking.name,
    phone: booking.phone,
    email: booking.email,
    date: booking.date,
    slot: booking.slot
  };

  sheet.appendRow([
    record.id,
    record.createdAt,
    safeSheetText_(record.name),
    safeSheetText_(record.phone),
    record.date,
    record.slot,
    '寄送中',
    safeSheetText_(record.school),
    safeSheetText_(record.department),
    safeSheetText_(record.email)
  ]);
  return record;
}

function sendNotifications_(record) {
  const slotLabel = `${record.slot}–${addOneHour_(record.slot)}`;
  let adminSent = false;
  let userSent = false;

  try {
    MailApp.sendEmail({
      to: NOTIFICATION_EMAIL,
      subject: `【新預約】${record.date} ${slotLabel}`,
      body:
        `收到一筆新的預約：\n\n` +
        `學校：${record.school}\n` +
        `科系：${record.department}\n` +
        `姓名：${record.name}\n` +
        `LINE 聯絡方式：${record.phone}\n` +
        `Email：${record.email}\n` +
        `日期：${record.date}\n` +
        `時段：${slotLabel}\n` +
        `預約編號：${record.id}\n` +
        `建立時間：${record.createdAt} (${TIME_ZONE})`
    });
    adminSent = true;
  } catch (error) {
    console.error(`寄送管理者預約通知失敗 (${record.id}): ${error.message}`);
  }

  try {
    MailApp.sendEmail({
      to: record.email,
      subject: `【預約成功】${record.date} ${slotLabel}`,
      body:
        `您好，您的升學輔導預約已完成。\n\n` +
        `學校：${record.school}\n` +
        `科系：${record.department}\n` +
        `聯絡人：${record.name}\n` +
        `LINE 聯絡方式：${record.phone}\n` +
        `日期：${record.date}\n` +
        `時段：${slotLabel}\n` +
        `預約編號：${record.id}\n\n` +
        `如需更改或取消預約，請聯絡管理者。`
    });
    userSent = true;
  } catch (error) {
    console.error(`寄送預約者確認信失敗 (${record.id}): ${error.message}`);
  }

  return { adminSent: adminSent, userSent: userSent };
}

function updateEmailStatus_(bookingId, status) {
  const sheet = ensureSheet_();
  const finder = sheet.getRange(2, 1, Math.max(sheet.getLastRow() - 1, 1), 1)
    .createTextFinder(bookingId)
    .matchEntireCell(true)
    .findNext();
  if (finder) sheet.getRange(finder.getRow(), 7).setValue(status);
}

function getAdminSummary_() {
  const sheet = ensureSheet_();
  const timeZone = sheet.getParent().getSpreadsheetTimeZone();
  const values = sheet.getDataRange().getValues().slice(1);
  const bySlot = {};
  VALID_SLOTS.forEach((slot) => { bySlot[slot] = 0; });
  const byDay = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  const users = {};
  const bookings = [];

  values.forEach((row) => {
    const date = asSheetDateKey_(row[4], timeZone);
    const slot = asSlot_(row[5], timeZone);
    if (!date || !VALID_SLOTS.includes(slot)) return;
    const phone = stripSheetText_(row[3]);
    const dayIndex = (parseDateKey_(date).getDay() + 6) % 7;
    bySlot[slot] += 1;
    byDay[dayIndex] += 1;
    users[phone] = true;
    bookings.push({
      date: date,
      slot: slot,
      name: stripSheetText_(row[2]),
      phone: phone,
      school: stripSheetText_(row[7]),
      department: stripSheetText_(row[8]),
      email: stripSheetText_(row[9]),
      emailStatus: String(row[6] || '')
    });
  });

  bookings.sort((left, right) => {
    const byDate = right.date.localeCompare(left.date);
    return byDate || VALID_SLOTS.indexOf(left.slot) - VALID_SLOTS.indexOf(right.slot);
  });

  return {
    bookings: bookings,
    bySlot: bySlot,
    byDay: byDay,
    uniqueUsers: Object.keys(users).length
  };
}

function assertAdmin_(key) {
  const expected = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!expected) throw httpError_('管理密碼尚未設定。');
  if (!key || String(key) !== expected) throw httpError_('管理密碼不正確。');
}

function safeSheetText_(value) {
  const text = String(value);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

function stripSheetText_(value) {
  return String(value || '').replace(/^'(=?[=+\-@])/, '$1');
}

function isDateKey_(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = parseDateKey_(value);
  return asDateKey_(parsed) === value;
}

function parseDateKey_(value) {
  const parts = value.split('-').map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
}

function asDateKey_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, TIME_ZONE, 'yyyy-MM-dd');
  if (typeof value === 'string' && isDateKeyRaw_(value)) return value;
  return '';
}

function asSheetDateKey_(value, timeZone) {
  if (value instanceof Date) return Utilities.formatDate(value, timeZone, 'yyyy-MM-dd');
  return asDateKey_(value);
}

function asSlot_(value, timeZone) {
  if (value instanceof Date) return Utilities.formatDate(value, timeZone, 'HH:mm');
  return String(value || '');
}

function isDateKeyRaw_(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split('-').map(Number);
  const parsed = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  return parsed.getFullYear() === parts[0] &&
    parsed.getMonth() === parts[1] - 1 &&
    parsed.getDate() === parts[2];
}

function addDateKey_(value, days) {
  const date = parseDateKey_(value);
  date.setDate(date.getDate() + days);
  return asDateKey_(date);
}

function addOneHour_(time) {
  const hour = Number(String(time).split(':')[0]) + 1;
  return `${String(hour).padStart(2, '0')}:00`;
}

function httpError_(message) {
  const error = new Error(message);
  error.isUserError = true;
  return error;
}

function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function jsonError_(error) {
  if (!error.isUserError) console.error(error);
  return ContentService.createTextOutput(JSON.stringify({
    ok: false,
    message: error.isUserError ? error.message : '伺服器發生錯誤，請稍後再試。'
  })).setMimeType(ContentService.MimeType.JSON);
}
