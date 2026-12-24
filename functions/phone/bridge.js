'use strict';
const installTicket = require('./ticket');
const installIncoming = require('./incoming');

module.exports = function install({ secrets = [], transcribe, region, draftActions }) {
  const options = { region, maxInstances: 2, minInstances: 0, concurrency: 8, timeoutSeconds: 60 };
  const phoneTicket = installTicket(options);
  const phoneExpense = installIncoming(options, { secrets, transcribe, draftActions });
  return { phoneExpense, phoneTicket };
};
