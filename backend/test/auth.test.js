const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const app = require('../src/app');

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function request(server, path, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: server.address().port,
        path,
        method: options.method || 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(options.headers || {}),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          resolve({ statusCode: res.statusCode, body: data ? JSON.parse(data) : null });
        });
      }
    );

    req.on('error', reject);
    if (options.body) req.write(JSON.stringify(options.body));
    req.end();
  });
}

test('API Integration: chặn đăng ký vai trò admin và trả 404 JSON cho route không tồn tại', async () => {
  const { server } = await startServer();

  try {
    const adminRegister = await request(server, '/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Hacker Admin',
        email: 'hacker@example.com',
        password: 'password123',
        role: 'admin',
      },
    });
    assert.ok([400, 403].includes(adminRegister.statusCode));

    const notFound = await request(server, '/api/does-not-exist-xyz');
    assert.equal(notFound.statusCode, 404);
    assert.ok(notFound.body?.message);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
