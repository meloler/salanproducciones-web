'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('assets/js/cookies.js', 'utf8');
const listeners = {};
const storage = new Map([['salan_consent', 'necessary']]);
const document = {
  addEventListener(name, fn) { listeners[name] = fn; },
  getElementById() { return null; },
  getElementsByTagName() { return [{ parentNode: { insertBefore() { throw Error('external script insertion blocked'); } } }]; },
  createElement() { return {}; }, querySelector() { return null; }, querySelectorAll() { return []; },
  documentElement: { lang: 'es' }
};
const window = { location: { href: 'https://salantest.invalid/conciertos/2027/mala-gestion/' }, addEventListener() {} };
vm.runInNewContext(source, { window, document, localStorage: {
  getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v), removeItem: k => storage.delete(k)
}, URL, Object, console });
listeners.DOMContentLoaded();
assert.equal(typeof listeners.click, 'function');
let calls = []; window.fbq = (...args) => calls.push(args);
function fire({trusted=true, consent='all', prevented=false, href='https://tickety.es/event?id=private&token=secret', id='mala-gestion-gran-canaria-03-04-2027', city='Telde'}={}) {
  storage.set('salan_consent', consent);
  const link = { href, closest: selector => selector === '[data-analytics-event-id]' ? {dataset:{analyticsEventId:id}} : selector === '[data-event-id]' ? null : selector === '[data-analytics-city]' ? {dataset:{analyticsCity:city}} : selector === '[data-analytics-location]' ? {dataset:{analyticsLocation:'event_page'}} : null };
  listeners.click({isTrusted:trusted, defaultPrevented:prevented, target:{closest:()=>link}});
}
fire({consent:'necessary'}); assert.equal(calls.length, 0, 'consent');
fire({trusted:false}); assert.equal(calls.length, 0, 'synthetic');
fire({prevented:true}); assert.equal(calls.length, 0, 'cancelled');
fire({href:'http://tickety.es/'}); assert.equal(calls.length, 0, 'HTTPS');
fire({href:'https://tickety.es.evil.invalid/'}); assert.equal(calls.length, 0, 'host allowlist');
fire({id:''}); assert.equal(calls.length, 0, 'event ID');
fire(); assert.equal(calls.length, 1, 'eligible click counted once');
const [kind, name, props] = calls[0];
assert.equal(kind, 'trackCustom'); assert.equal(name, 'TicketClick');
assert.equal(props.concert_id, 'mala-gestion-gran-canaria-03-04-2027');
assert.equal(props.ticket_provider, 'tickety'); assert.equal(props.city, 'Telde');
assert.equal(props.language, 'es'); assert.equal(props.button_location, 'event_page');
assert.equal(Object.keys(props).some(k => /url|token|email|text/i.test(k)), false);
assert.equal(JSON.stringify(props).includes('secret'), false);
console.log('PASS: consent, synthetic/cancelled events, HTTPS allowlist, attribution and minimization');
