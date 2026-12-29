'use strict';
const installTicket = require('./ticket');
const installIncoming = require('./incoming');

module.exports = function install({ secrets = [], transcribe, region }) {
  const options = { region, maxInstances: 2, minInstances: 0, concurrency: 8, timeoutSeconds: 60 };
  const phoneTicket = installTicket(options);
  const phoneExpense = installIncoming(options, { secrets, transcribe });
  return { phoneExpense, phoneTicket };
};
