const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');

const paymentModel = require('../src/models/paymentModel');
const {
  normalizeWebhookRecords,
  extractIncomingWebhookToken,
  handleHouseWebhook,
} = require('../src/controllers/paymentController');
const { isValidExpoPushToken } = require('../src/services/pushNotificationService');
const { registerSseClient, emitToUser, emitToAdmins } = require('../src/services/realtimeService');

test('Payment Webhook: chuẩn hóa SePay (tiền vào / tiền ra), Casso V1 và Casso V2', () => {
  // SePay tiền vào
  const sepayIn = normalizeWebhookRecords({
    id: 901,
    transferType: 'in',
    transferAmount: 3200000,
    content: 'HD101T12B55 thanh toan tien phong',
    accountNumber: '0123456789',
  });
  assert.equal(sepayIn.length, 1);
  assert.equal(sepayIn[0].amount, 3200000);
  assert.equal(sepayIn[0].description, 'HD101T12B55 thanh toan tien phong');

  // SePay tiền ra -> bỏ qua
  const sepayOut = normalizeWebhookRecords({
    id: 902,
    transferType: 'out',
    transferAmount: 500000,
    content: 'Rut tien',
  });
  assert.equal(sepayOut.length, 0);

  // Casso V1 (mảng)
  const cassoV1 = normalizeWebhookRecords({
    data: [{ id: 1, amount: 2500000, description: 'HD202T12B10' }],
  });
  assert.equal(cassoV1.length, 1);
  assert.equal(cassoV1[0].amount, 2500000);

  // Casso V2 (object)
  const cassoV2 = normalizeWebhookRecords({
    data: { id: 2, amount: 1800000, description: 'HD303T12B11', accountNumber: '999999' },
  });
  assert.equal(cassoV2.length, 1);
  assert.equal(cassoV2[0].amount, 1800000);
  assert.equal(cassoV2[0].bank_sub_acc_id, '999999');
});

test('Payment Webhook: trích xuất token bảo mật từ header Casso và SePay', () => {
  assert.equal(extractIncomingWebhookToken({ headers: { 'secure-token': 'sec_123' } }), 'sec_123');
  assert.equal(extractIncomingWebhookToken({ headers: { authorization: 'Apikey sep_456' } }), 'sep_456');
  assert.equal(extractIncomingWebhookToken({ headers: { authorization: 'Bearer tok_789' } }), 'tok_789');
  assert.equal(extractIncomingWebhookToken({ headers: {} }), '');
});

test('Payment Webhook: từ chối 401 khi sai webhook_secret của nhà trọ', async () => {
  const originalGetSettings = paymentModel.getHouseBankingSettings;
  paymentModel.getHouseBankingSettings = async () => ({
    webhookSecret: 'secret_house_99',
  });

  try {
    const req = {
      params: { houseId: '5' },
      headers: { authorization: 'Apikey wrong_secret' },
      body: { transferType: 'in', transferAmount: 2000000, content: 'HD101T12B1' },
    };
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };

    await handleHouseWebhook(req, res);
    assert.equal(res.statusCode, 401);
  } finally {
    paymentModel.getHouseBankingSettings = originalGetSettings;
  }
});

test('Push Notification & SSE Realtime: xác thực Expo Token và phát sự kiện SSE', () => {
  assert.equal(isValidExpoPushToken('ExponentPushToken[abc123XYZ]'), true);
  assert.equal(isValidExpoPushToken('ExpoPushToken[token_999]'), true);
  assert.equal(isValidExpoPushToken('invalid-token'), false);
  assert.equal(isValidExpoPushToken(''), false);

  const req = new EventEmitter();
  const chunks = [];
  const res = {
    writableEnded: false,
    setHeader() {},
    flushHeaders() {},
    write(chunk) {
      chunks.push(chunk);
    },
  };

  registerSseClient({ userId: 101, role: 'admin', req, res });
  emitToUser(101, 'notification', { title: 'Test' });
  emitToAdmins('admin_notification', { category: 'post_review' });
  req.emit('close');

  const combined = chunks.join('');
  assert.ok(combined.includes('event: connected'));
  assert.ok(combined.includes('event: notification'));
  assert.ok(combined.includes('event: admin_notification'));
});
