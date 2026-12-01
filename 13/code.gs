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