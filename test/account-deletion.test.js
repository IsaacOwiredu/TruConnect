const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

async function freePort() {
  const socket = net.createServer();
  await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

async function waitForDatabase(port, child, getError, getOutput) {
  let lastConnectionError;
  for (let attempt = 0; attempt < 150; attempt++) {
    if (getError()) throw getError();
    if (child.exitCode !== null) throw new Error('mongod stopped before startup.');
    const ready = await new Promise((resolve) => {
      const socket = net.connect(port, '127.0.0.1');
      socket.once('connect', () => { socket.destroy(); resolve(true); });
      socket.once('error', (error) => { lastConnectionError = error.message; resolve(false); });
    });
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('mongod did not start. ' + lastConnectionError + ' ' + getOutput().slice(-500));
}

test('users can delete their own account and associated data', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'truconnect-delete-test-'));
  const port = await freePort();
  const child = spawn(process.env.MONGOD_BINARY || 'mongod', [
    '--dbpath', root, '--bind_ip', '127.0.0.1', '--port', String(port), '--quiet',
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let spawnError;
  let output = '';
  child.stdout.on('data', (chunk) => { output = (output + chunk).slice(-3000); });
  child.stderr.on('data', (chunk) => { output = (output + chunk).slice(-3000); });
  child.on('error', (error) => { spawnError = error; });
  let database;
  let server;
  try {
    await waitForDatabase(port, child, () => spawnError || (child.exitCode !== null ? new Error(output) : null), () => output);
    if (spawnError) throw spawnError;
    process.env.NODE_ENV = 'test';
    process.env.SESSION_SECRET = 'test-session-secret-for-account-deletion-12345';
    process.env.MONGODB_URI = `mongodb://127.0.0.1:${port}/deletion_test?directConnection=true`;
    process.env.TRUCONNECT_PRIVATE_UPLOAD_DIR = path.join(root, 'verification');
    database = require('../src/config/database');
    await database.connectDatabase();
    const bcrypt = require('bcrypt');
    const { User, Worker, Favorite, Review, Report, VerificationRequest, EmailNotification } = require('../src/models');
    const password = 'A-test-password-12345!';
    const passwordHash = await bcrypt.hash(password, 4);
    const customer = await User.create({ fullName: 'Test Customer', email: 'customer@example.test', role: 'customer', passwordHash });
    const provider = await User.create({ fullName: 'Test Worker', email: 'worker@example.test', role: 'worker', passwordHash });
    const admin = await User.create({ fullName: 'Test Admin', email: 'admin@example.test', role: 'admin', passwordHash });
    const worker = await Worker.create({ user: provider._id });
    await Favorite.create({ customer: customer._id, worker: worker._id });
    await Report.create({ reporter: customer._id, targetUser: provider._id, targetWorker: worker._id, reason: 'other', details: 'Example report details.' });
    await fs.mkdir(process.env.TRUCONNECT_PRIVATE_UPLOAD_DIR);
    const documentPath = path.join(process.env.TRUCONNECT_PRIVATE_UPLOAD_DIR, 'test.pdf');
    await fs.writeFile(documentPath, '%PDF-test');
    await VerificationRequest.create({ worker: worker._id, submittedBy: provider._id, documents: [{ storageKey: 'test.pdf', contentType: 'application/pdf', sizeBytes: 9 }] });
    server = require('../src/app')().listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    async function call(route, session, method = 'GET', body, csrf) {
      const headers = {};
      if (session.cookie) headers.cookie = session.cookie;
      if (csrf) headers['x-csrf-token'] = csrf;
      if (body) headers['content-type'] = 'application/json';
      const response = await fetch(base + route, { method, headers, body: body ? JSON.stringify(body) : undefined });
      const cookie = response.headers.get('set-cookie');
      if (cookie) session.cookie = cookie.split(';')[0];
      return { status: response.status, json: await response.json() };
    }
    async function token(session) {
      return (await call('/api/v1/auth/csrf', session)).json.data.csrfToken;
    }
    async function login(email) {
      const session = {};
      const result = await call('/api/v1/auth/login', session, 'POST', { email, password }, await token(session));
      assert.equal(result.status, 200);
      return session;
    }
    const customerSession = await login(customer.email);
    const workerSession = await login(provider.email);
    const adminSession = await login(admin.email);
    assert.equal((await call('/api/v1/auth/me', adminSession, 'DELETE', { password }, await token(adminSession))).status, 409);
    const statusPath = '/api/v1/admin/users/' + provider._id + '/status';
    assert.equal((await call(statusPath, adminSession, 'PATCH', { accountStatus: 'suspended' }, await token(adminSession))).status, 400);
    assert.equal((await call(statusPath, adminSession, 'PATCH', { accountStatus: 'suspended', reason: 'Incomplete documentation' }, await token(adminSession))).status, 200);
    const suspensionEmail = await EmailNotification.findOne({ user: provider._id }).lean();
    assert.match(suspensionEmail.message, /Incomplete documentation/);
    assert.equal((await call(statusPath, adminSession, 'PATCH', { accountStatus: 'active' }, await token(adminSession))).status, 200);
    assert.equal(await EmailNotification.countDocuments({ user: provider._id }), 2);
    const workerInbox = await call('/api/v1/workers/me/notifications', workerSession);
    assert.equal(workerInbox.status, 200);
    assert.equal(workerInbox.json.data.length, 2);
    assert.equal((await call('/api/v1/workers/me/notifications/read', workerSession, 'POST', undefined, await token(workerSession))).status, 200);
    assert.equal((await call('/api/v1/workers/me/account', workerSession, 'PATCH', { fullName: 'Updated Worker' }, await token(workerSession))).status, 200);
    const bookingResponse = await call('/api/v1/bookings', customerSession, 'POST', {
      workerId: String(worker._id), details: 'Repair the kitchen wiring.', location: 'Accra', preferredDate: '2099-06-15',
    }, await token(customerSession));
    assert.equal(bookingResponse.status, 201);
    const bookingId = bookingResponse.json.data.id;
    const bookingPath = '/api/v1/bookings/' + bookingId;
    const messagePath = '/api/v1/messages/' + bookingId;
    assert.equal((await call(messagePath, customerSession, 'POST', { body: 'Can you inspect the wiring?' }, await token(customerSession))).status, 201);
    assert.equal((await call(messagePath, workerSession)).json.data[0].body, 'Can you inspect the wiring?');
    assert.equal((await call('/api/v1/messages', workerSession)).json.data[0].unread, 1);
    assert.equal((await call(messagePath + '/read', workerSession, 'POST', undefined, await token(workerSession))).status, 200);
    assert.equal((await call('/api/v1/messages', workerSession)).json.data[0].unread, 0);
    assert.equal((await call(bookingPath, workerSession, 'PATCH', { status: 'completed' }, await token(workerSession))).status, 409);
    assert.equal((await call('/api/v1/bookings/mine', workerSession)).json.data[0].status, 'pending');
    assert.equal((await call('/api/v1/bookings/mine', customerSession)).json.data[0].id, bookingId);
    assert.equal((await call(bookingPath, workerSession, 'PATCH', { status: 'accepted' }, await token(workerSession))).status, 200);
    assert.equal((await call(bookingPath, workerSession, 'PATCH', { status: 'completed' }, await token(workerSession))).status, 200);
    assert.equal((await call(bookingPath + '/review', customerSession, 'POST', { rating: 5, body: 'Excellent work.' }, await token(customerSession))).status, 201);
    assert.equal((await call(bookingPath + '/review', customerSession, 'POST', { rating: 5, body: 'Excellent work.' }, await token(customerSession))).status, 409);
    const second = await call('/api/v1/bookings', customerSession, 'POST', {
      workerId: String(worker._id), details: 'Inspect the outdoor wiring.', location: 'Accra', preferredDate: '2099-06-16',
    }, await token(customerSession));
    assert.equal(second.status, 201);
    assert.equal((await call('/api/v1/bookings/' + second.json.data.id + '/cancel', customerSession, 'POST', undefined, await token(customerSession))).status, 200);
    const inbox = await call('/api/v1/customer/notifications', customerSession);
    assert.ok(inbox.json.data.length > 0);
    assert.equal((await call('/api/v1/customer/notifications/read', customerSession, 'POST', undefined, await token(customerSession))).status, 200);
    assert.ok((await call('/api/v1/customer/notifications', customerSession)).json.data.every((item) => item.readAt));
    assert.equal((await call('/api/v1/customer/profile', customerSession, 'PATCH', { fullName: 'Updated Customer' }, await token(customerSession))).status, 200);
    assert.equal((await call('/api/v1/auth/me', customerSession, 'DELETE', { password })).status, 403);
    assert.equal((await call('/api/v1/auth/me', customerSession, 'DELETE', { password: 'incorrect' }, await token(customerSession))).status, 400);
    assert.ok(await User.exists({ _id: customer._id }));
    assert.equal((await call('/api/v1/auth/me', customerSession, 'DELETE', { password }, await token(customerSession))).status, 200);
    assert.equal(await User.exists({ _id: customer._id }), null);
    assert.equal(await Favorite.countDocuments(), 0);
    assert.equal(await Review.countDocuments(), 0);
    assert.equal(await Report.countDocuments(), 0);
    assert.equal((await call('/api/v1/auth/me', customerSession)).status, 401);
    assert.equal((await call('/api/v1/auth/me', workerSession, 'DELETE', { password }, await token(workerSession))).status, 200);
    assert.equal(await Worker.countDocuments(), 0);
    assert.equal(await VerificationRequest.countDocuments(), 0);
    await assert.rejects(fs.access(documentPath), { code: 'ENOENT' });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (database) await database.disconnectDatabase();
    if (child.exitCode === null && !spawnError) {
      const stopped = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await stopped;
    }
    await fs.rm(root, { recursive: true, force: true });
  }
});
