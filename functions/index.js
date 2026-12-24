'use strict';
const { initializeApp } = require('firebase-admin/app');

initializeApp();

// Only Firebase entry points belong here. Keep the deployed function names flat.
module.exports = {
  ...require('./admin-overview'),
  ...require('./admin-accounts'),
  ...require('./notice-endpoints'),
  ...require('./admin-messages'),
  ...require('./ai-key-endpoints'),
  ...require('./action-endpoints'),
  ...require('./review-endpoint'),
  backupSnapshotSignature: require('./backup-snapshot').backupSnapshotSignature,
};
