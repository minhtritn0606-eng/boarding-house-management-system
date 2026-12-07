/**
 * Expo Push Notification Service
 * Gửi thông báo đẩy (Push Notification) qua Expo Push API khi chủ trọ đóng ứng dụng.
 */

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const EXPO_TOKEN_REGEX = /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/;

function isValidExpoPushToken(token) {
  return typeof token === 'string' && EXPO_TOKEN_REGEX.test(token.trim());
}

/**
 * Gửi push notification tới danh sách Expo Push Tokens
 * @param {string[]} tokens
 * @param {{ title: string, body: string, data?: Record<string, any> }} payload
 * @returns {Promise<{ sent: number, invalidTokens: string[] }>}
 */
async function sendExpoPushMessages(tokens, { title, body, data = {} }) {
  const validTokens = Array.from(
    new Set((tokens || []).map((t) => String(t || '').trim()).filter(isValidExpoPushToken))
  );

  if (validTokens.length === 0) {
    return { sent: 0, invalidTokens: [] };
  }

  const messages = validTokens.map((to) => ({
    to,
    sound: 'default',
    title: String(title || 'Thông báo mới'),
    body: String(body || ''),
    data,
    priority: 'high',
    channelId: 'default',
  }));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(EXPO_PUSH_ENDPOINT, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages),
      signal: controller.signal,
    });

    const json = await response.json().catch(() => ({}));
    const tickets = Array.isArray(json?.data) ? json.data : [];
    const invalidTokens = [];

    tickets.forEach((ticket, idx) => {
      if (ticket?.status === 'error' && ticket?.details?.error === 'DeviceNotRegistered') {
        if (validTokens[idx]) invalidTokens.push(validTokens[idx]);
      }
    });

    return { sent: validTokens.length - invalidTokens.length, invalidTokens };
  } catch (err) {
    console.warn('[PushNotification] Không thể gửi tới Expo Push API:', err.message);
    return { sent: 0, invalidTokens: [] };
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  isValidExpoPushToken,
  sendExpoPushMessages,
};
