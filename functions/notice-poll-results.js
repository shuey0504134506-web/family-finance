'use strict';
const { HttpsError } = require('firebase-functions/v2/https');

const MAX_POLLS = 50;
const RESULT_FIELDS = ['title', 'question', 'options', 'counts', 'createdAt'];

function projectResult(doc) {
  const { title, question, options, counts, createdAt } = doc.data() ?? {};
  if (typeof doc.id !== 'string' || !/^[a-zA-Z0-9]{20}$/.test(doc.id) || typeof title !== 'string' || title.length > 80 ||
      typeof question !== 'string' || !question.trim() || question.length > 160 ||
      !Array.isArray(options) || options.length < 2 || options.length > 6 ||
      !options.every(option => typeof option === 'string' && option.trim() && option.length <= 80) ||
      !Array.isArray(counts) || counts.length !== options.length ||
      !counts.every(count => Number.isSafeInteger(count) && count >= 0) ||
      !Number.isSafeInteger(counts.reduce((sum, count) => sum + count, 0)) ||
      !Number.isSafeInteger(createdAt) || createdAt <= 0 || !Number.isFinite(new Date(createdAt).getTime())) return null;
  return { id: doc.id, title, question, options, counts, createdAt };
}

function noticePollResultsHandler({ requireAdmin, getFirestore }) {
  return async request => {
    await requireAdmin(request);
    const uid = request.data?.adminUid;
    if (uid !== undefined && uid !== request.auth?.uid) throw new HttpsError('permission-denied', 'החשבון התחלף');
    // Load only the fields rendered by the aggregate results panel.
    const snapshot = await getFirestore().collection('noticePolls').orderBy('createdAt', 'desc')
      .limit(MAX_POLLS).select(...RESULT_FIELDS).get();
    return snapshot.docs.map(projectResult).filter(Boolean);
  };
}

module.exports = { noticePollResultsHandler };
