'use strict';

function verifiedAdminSession(token, current, allowedEmails) {
  const email = typeof token?.email === 'string' ? token.email.toLowerCase() : '';
  const currentEmail = typeof current?.email === 'string' ? current.email.toLowerCase() : '';
  const validAfter = current?.tokensValidAfterTime == null ? 0 : Date.parse(current.tokensValidAfterTime);
  return !!email && allowedEmails.includes(email) && email === currentEmail
    && token.email_verified === true && current.emailVerified === true && current.disabled === false
    && Number.isInteger(token.auth_time) && token.auth_time > 0
    && Number.isFinite(validAfter) && token.auth_time * 1000 >= validAfter;
}

function bulkApprovalUpdate(current, now) {
  if (current !== undefined && (current?.status !== 'pending' || current?.deletionPending === true)) return null;
  return { status: 'approved', createdAt: current?.createdAt ?? now, decidedAt: now };
}

const FINISH_REASONS = new Set([
  'stop', 'length', 'content_filter', 'tool_calls', 'function_call',
  'end_turn', 'max_tokens', 'stop_sequence', 'tool_use', 'pause_turn', 'refusal', 'model_context_window_exceeded',
  'STOP', 'MAX_TOKENS', 'SAFETY', 'RECITATION', 'LANGUAGE', 'BLOCKLIST', 'PROHIBITED_CONTENT',
  'SPII', 'MALFORMED_FUNCTION_CALL', 'UNEXPECTED_TOOL_CALL', 'NO_IMAGE', 'OTHER',
  'FINISH_REASON_UNSPECIFIED', 'BLOCK_REASON_UNSPECIFIED', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT',
]);

function safeFinishReason(value) {
  if (value == null || value === '') return '';
  return FINISH_REASONS.has(value) ? value : 'unknown';
}

module.exports = { verifiedAdminSession, bulkApprovalUpdate, safeFinishReason };
