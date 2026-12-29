// Payment gateway (IPG) adapters. monetize.js only talks to this interface, so switching gateway
// (Terminus's IPG now → the owner's own business IPG later) is env-only: PAY_PROVIDER + that provider's keys.
//
// Adapter shape:
//   name            string stored in payments.provider
//   live            true when keys are configured
//   checkout(o)     → { action, fields } (hosted form POST) or { redirect } (hosted page URL)
//                     o = { origin, orderId, items, usd, recurring, user }
//   notifyPath      webhook path registered by monetize (CSRF-exempt in lib/security.js)
//   parseNotify(body) → null (bad signature) | { orderId, status: 'paid'|'pending'|'cancelled'|'failed'|'chargeback',
//                                               amount, currency, providerRef, subId, raw }
//
// To add a new IPG: write an adapter below, add it to ADAPTERS, add its notifyPath to csrfExempt in
// lib/security.js, then set PAY_PROVIDER=<name> and its keys in the Roar env. No feature code changes.
const crypto = require('crypto');
const md5U = s => crypto.createHash('md5').update(s).digest('hex').toUpperCase();

function payhere(env) {
  const MID = env.PAYHERE_MERCHANT_ID || '', SECRET = env.PAYHERE_MERCHANT_SECRET || '', SANDBOX = env.PAYHERE_SANDBOX !== '0';
  return {
    name: 'payhere', live: !!(MID && SECRET), notifyPath: '/api/pay/payhere/notify',
    checkout({ origin, orderId, items, usd, recurring, user }) {
      const [first, ...rest] = (user.name || 'Shukr Member').split(' ');
      const amount = (Math.round(+usd * 100) / 100).toFixed(2);
      const fields = { merchant_id: MID, return_url: origin + '/#/premium?paid=' + orderId, cancel_url: origin + '/#/premium?cancel=' + orderId, notify_url: origin + '/api/pay/payhere/notify',
        order_id: orderId, items, currency: 'USD', amount, first_name: first, last_name: rest.join(' ') || '-', email: user.email, phone: '0000000000', address: '-', city: '-', country: 'Sri Lanka' };
      if (recurring) { fields.recurrence = '1 Month'; fields.duration = 'Forever'; }
      fields.hash = md5U(MID + orderId + amount + 'USD' + md5U(SECRET));
      return { action: SANDBOX ? 'https://sandbox.payhere.lk/pay/checkout' : 'https://www.payhere.lk/pay/checkout', fields };
    },
    parseNotify(b = {}) {
      const sig = md5U((b.merchant_id || '') + (b.order_id || '') + (b.payhere_amount || '') + (b.payhere_currency || '') + (b.status_code || '') + md5U(SECRET));
      if (b.merchant_id !== MID || sig !== b.md5sig) return null;
      const status = { '2': 'paid', '0': 'pending', '-1': 'cancelled', '-2': 'failed', '-3': 'chargeback' }[b.status_code] || 'failed';
      return { orderId: b.order_id, status, amount: +b.payhere_amount, currency: b.payhere_currency, providerRef: b.payment_id, subId: b.subscription_id, raw: b };
    },
  };
}

const ADAPTERS = { payhere };

module.exports = function payProvider(env = process.env) {
  const key = String(env.PAY_PROVIDER || 'payhere').toLowerCase();
  if (!ADAPTERS[key]) { console.error(`PAY_PROVIDER "${key}" is not implemented; using demo checkout`); return { name: key, live: false, notifyPath: null, checkout: () => ({}), parseNotify: () => null }; }
  return ADAPTERS[key](env);
};
module.exports.ADAPTERS = ADAPTERS;
