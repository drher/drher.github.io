<<<<<<< HEAD
const TIME_ZONE = 'Asia/Taipei';
const NOTIFICATION_EMAIL = 'drhermail@gmail.com';
const SPREADSHEET_PROPERTY = 'RESERVATION_SPREADSHEET_ID';
const SHEET_NAME = '預約總表';
const VALID_SLOTS = ['morning', 'afternoon', 'evening'];

function doGet(e) {
  const action = e && e.parameter && e.parameter.action;
  try {
    if (!action) {
      const template = HtmlService.createTemplateFromFile('index');
      template.GAS_EXEC_URL = ScriptApp.getService().getUrl();
      return template.evaluate()
        .setTitle('一週預約系統')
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

    const notificationSent = sendNotification_(record);
    if (notificationSent) updateEmailStatus_(record.id, '已送出');
    else updateEmailStatus_(record.id, '送出失敗');

    return jsonOutput_({ ok: true, id: record.id, notificationSent: notificationSent });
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
    spreadsheet = SpreadsheetApp.create('一週預約系統資料');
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
    sheet.appendRow(['預約編號', '建立時間', '姓名', '手機', '日期', '時段', 'Email 狀態']);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, 7).setFontWeight('bold').setBackground('#e8eefc');
    sheet.autoResizeColumns(1, 7);
  }
  return sheet;
}

function validateBooking_(payload) {
  const name = String(payload.name || '').trim();
  const phone = String(payload.phone || '').trim();
  const date = String(payload.date || '').trim();
  const slot = String(payload.slot || '').trim();

  if (!name || name.length > 30) throw httpError_('姓名格式不正確。');
  if (!/^09\d{8}$/.test(phone)) throw httpError_('手機號碼格式不正確。');
  if (!isDateKey_(date)) throw httpError_('預約日期格式不正確。');
  if (!VALID_SLOTS.includes(slot)) throw httpError_('預約時段不正確。');

  const today = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd');
  if (date < today) throw httpError_('不能預約過去的日期。');

  return { name: name, phone: phone, date: date, slot: slot };
}

function getAvailability_(weekStart) {
  if (!isDateKey_(weekStart)) throw httpError_('週次日期格式不正確。');
  const weekEnd = addDateKey_(weekStart, 6);
  const values = ensureSheet_().getDataRange().getValues().slice(1);
  const booked = {};

  values.forEach((row) => {
    const date = asDateKey_(row[4]);
    const slot = String(row[5] || '');
    if (date >= weekStart && date <= weekEnd && VALID_SLOTS.includes(slot)) {
      booked[`${date}|${slot}`] = true;
    }
  });
  return booked;
}

function createBooking_(booking) {
  const sheet = ensureSheet_();
  const values = sheet.getDataRange().getValues();

  for (let index = 1; index < values.length; index += 1) {
    if (asDateKey_(values[index][4]) === booking.date && String(values[index][5]) === booking.slot) {
      throw httpError_('這個時段剛剛已被預約，請重新選擇。');
    }
  }

  const record = {
    id: Utilities.getUuid(),
    createdAt: Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd HH:mm:ss'),
    name: booking.name,
    phone: booking.phone,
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
    '寄送中'
  ]);
  return record;
}

function sendNotification_(record) {
  const slotNames = { morning: '早時段 09:00–12:00', afternoon: '中時段 13:00–17:00', evening: '晚時段 18:00–21:00' };
  try {
    MailApp.sendEmail({
      to: NOTIFICATION_EMAIL,
      subject: `【新預約】${record.date} ${slotNames[record.slot]}`,
      body:
        `收到一筆新的預約：\n\n` +
        `姓名：${record.name}\n` +
        `手機：${record.phone}\n` +
        `日期：${record.date}\n` +
        `時段：${slotNames[record.slot]}\n` +
        `預約編號：${record.id}\n` +
        `建立時間：${record.createdAt} (${TIME_ZONE})`
    });
    return true;
  } catch (error) {
    console.error(`寄送預約通知失敗 (${record.id}): ${error.message}`);
    return false;
  }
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
  const values = ensureSheet_().getDataRange().getValues().slice(1);
  const bySlot = { morning: 0, afternoon: 0, evening: 0 };
  const byDay = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  const users = {};
  const bookings = [];

  values.forEach((row) => {
    const date = asDateKey_(row[4]);
    const slot = String(row[5] || '');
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
=======
const LINE_TOKEN_PROPERTY = 'obALMUkybfcvVV8dKk3cB4V+TrBdJWIEpx+GgXYXdGC8FerhK3oVZQ324O/13l6pkRsSbOiWjgPuu+1nrlNnC6dnmm7UEB88wZYOuXyssAOSaOq5nQ4pnA0lOvXNUcfbvkhRkHg49sshNrgRapOTPwdB04t89/1O/w1cDnyilFU=';
const LINE_REPLY_URL = 'https://api.line.me/v2/bot/message/reply';

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return ContentService.createTextOutput('ok');
    }

    const body = JSON.parse(e.postData.contents);
    const events = Array.isArray(body.events) ? body.events : [];

    events.forEach(function(event) {
      if (!event.replyToken || event.type !== 'message') {
        return;
      }

      try {
        replyToLine_(event.replyToken, buildReplyText_(event.message));
      } catch (error) {
        Logger.log('LINE event handling failed: %s', error.message || error);
      }
    });
  } catch (error) {
    Logger.log('Webhook processing failed: %s', error.message || error);
  }

  return ContentService.createTextOutput('ok');
}

function buildReplyText_(message) {
  if (message && message.type === 'text') {
    return '機器人讀到：' + (message.text || '');
  }

  const messageType = message && message.type ? message.type : 'unknown';
  return '機器人讀到一則「' + messageType + '」訊息。';
}

function replyToLine_(replyToken, text) {
  const channelAccessToken = PropertiesService.getScriptProperties()
    .getProperty(LINE_TOKEN_PROPERTY);

  if (!channelAccessToken) {
    throw new Error('請先設定指令碼屬性 LINE_CHANNEL_ACCESS_TOKEN。');
  }

  const response = UrlFetchApp.fetch(LINE_REPLY_URL, {
    method: 'post',
    contentType: 'application/json; charset=UTF-8',
    headers: {
      Authorization: 'Bearer ' + channelAccessToken
    },
    payload: JSON.stringify({
      replyToken: replyToken,
      messages: [{
        type: 'text',
        text: text
      }]
    }),
    muteHttpExceptions: true
  });

  const statusCode = response.getResponseCode();
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error('LINE reply failed (' + statusCode + '): ' + response.getContentText());
  }
}
>>>>>>> a13e7af6ee518ed20548b4bf0a10210e90a71404
