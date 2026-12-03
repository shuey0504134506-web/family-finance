'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { verifiedAdminSession, bulkApprovalUpdate, safeFinishReason } = require('./security');

test('administrator session must match current verified and enabled account', () => {
  const allow = ['admin@example.test'];
  const token = { email: 'admin@example.test', email_verified: true, auth_time: 1700000000 };
  const user = { email: 'Admin@example.test', emailVerified: true, disabled: false };
  assert.equal(verifiedAdminSession(token, user, allow), true);
  assert.equal(verifiedAdminSession(token, { ...user, disabled: true }, allow), false);
  assert.equal(verifiedAdminSession(token, { ...user, emailVerified: false }, allow), false);
  assert.equal(verifiedAdminSession(token, { ...user, email: 'other@example.test' }, allow), false);
  assert.equal(verifiedAdminSession({ ...token, email_verified: false }, user, allow), false);
  assert.equal(verifiedAdminSession(token, user, []), false);
  assert.equal(verifiedAdminSession(token, { ...user, tokensValidAfterTime: new Date(1700000001000).toUTCString() }, allow), false);
  assert.equal(verifiedAdminSession(token, { ...user, tokensValidAfterTime: 'invalid' }, allow), false);
});

test('bulk approval only updates undecided accounts, preserving creation time', () => {
  assert.deepEqual(bulkApprovalUpdate(undefined, 20), { status: 'approved', createdAt: 20, decidedAt: 20 });
  assert.deepEqual(bulkApprovalUpdate({ status: 'pending', createdAt: 10 }, 20), { status: 'approved', createdAt: 10, decidedAt: 20 });
  for (const current of [{ status: 'approved' }, { status: 'blocked' }, { status: 'pending', deletionPending: true }, {}]) {
    assert.equal(bulkApprovalUpdate(current, 20), null);
  }
});

test('only known provider finish reasons reach diagnostics', () => {
  assert.equal(safeFinishReason('STOP'), 'STOP');
  assert.equal(safeFinishReason('end_turn'), 'end_turn');
  assert.equal(safeFinishReason(''), '');
  assert.equal(safeFinishReason('not an enum'), 'unknown');
  assert.equal(safeFinishReason({}), 'unknown');
});
