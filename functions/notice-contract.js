'use strict';
const { HttpsError } = require('firebase-functions/v2/https');
const { attach } = require('./notice-files');

// The installed client always serializes content (even {buttons: []}).
// Any operation metadata commits a request to the checked receipt protocol.
function noticeHandler({ requireAdmin, deliverStructured, deliverInstalled }) {
  return async (request) => {
    await requireAdmin(request);
    const data = request.data ?? {};
    if (['operationId', 'adminUid', 'audienceKey', 'broadcast'].some((key) => Object.hasOwn(data, key))) {
      return deliverStructured(request);
    }
    return deliverInstalled(data);
  };
}

async function installedNotice(db, { title, text, content, file }) {
  const id = db.collection('approvals').doc().id;
  const notice = { id, title, text, createdAt: Date.now() };
  if (content != null) {
    const { parseContent } = await import('./notice-content.mjs');
    try {
      notice.content = parseContent(content);
    } catch {
      throw new HttpsError('invalid-argument', 'תוכן הודעה לא תקין');
    }
  }
  notice.file = await attach(db, file);
  const poll = notice.content?.poll;
  if (poll) {
    await db
      .collection('noticePolls')
      .doc(id)
      .create({
        ...poll,
        title,
        createdAt: notice.createdAt,
        counts: poll.options.map(() => 0),
      });
  }
  return notice;
}

module.exports = { noticeHandler, installedNotice };
