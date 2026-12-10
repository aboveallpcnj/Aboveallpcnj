import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { populateCampaignSource, trackAcceptedCallback } from '../assets/lead-measurement.js';
import { initContactForm } from '../assets/contact-form.js';

const pixelCode = await readFile(new URL('../assets/meta-pixel.js', import.meta.url), 'utf8');

function pixelFixture(gpc = false) {
  const listeners = {}, scripts = [];
  const document = {
    createElement() { return {}; },
    getElementsByTagName() { return [{ parentNode: { insertBefore(script) { scripts.push(script); } } }]; },
    addEventListener(name, listener) { (listeners[name] ??= []).push(listener); },
  };
  const navigator = { globalPrivacyControl: gpc };
  const window = { navigator };
  const context = vm.createContext({ window, document, navigator });
  const run = () => vm.runInContext(pixelCode, context);
  const events = () => Array.from(window.fbq?.queue ?? [], args => Array.from(args));
  return { window, listeners, scripts, run, events };
}

test('one initialization/PageView and one delegated Contact even if the script is included twice', () => {
  const f = pixelFixture();
  f.run();
  f.run();
  assert.equal(f.scripts.length, 1);
  assert.equal(f.scripts[0].src, 'https://connect.facebook.net/en_US/fbevents.js');
  assert.deepEqual(f.events(), [
    ['set', 'autoConfig', false, '2438338576696095'],
    ['init', '2438338576696095'],
    ['track', 'PageView'],
  ]);
  assert.equal(f.listeners.click.length, 1);
  f.listeners.click[0]({ target: { closest: () => null } });
  f.listeners.click[0]({ target: {} });
  assert.equal(f.events().length, 3);
  f.listeners.click[0]({ target: { closest: selector => selector === 'a[href^="tel:"]' ? {} : null } });
  assert.deepEqual(f.events().at(-1), ['track', 'Contact']);
  assert.equal(f.events().filter(event => event[1] === 'Contact').length, 1);
});

test('Global Privacy Control prevents Meta loading and all configured Meta events', () => {
  const f = pixelFixture(true);
  f.run();
  assert.equal(f.scripts.length, 0);
  assert.equal(f.window.fbq, undefined);
  let metaCalls = 0, googleCalls = 0;
  trackAcceptedCallback({ navigator: { globalPrivacyControl: true }, fbq() { metaCalls++; }, gtag() { googleCalls++; } });
  assert.equal(metaCalls, 0);
  assert.equal(googleCalls, 1);
});

function attributionFixture(search = '', storage = new Map()) {
  const fields = [{ name: 'leadSource', value: 'Friend or neighbor', type: 'select' }];
  const form = {
    ownerDocument: { createElement() { return {}; } },
    querySelector() { return fields.find(field => field.name === 'source' && field.type === 'hidden'); },
    appendChild(field) { fields.push(field); },
  };
  const browser = {
    location: { search },
    sessionStorage: {
      setItem: (key, value) => storage.set(key, value),
      getItem: key => storage.get(key) ?? null,
      removeItem: key => storage.delete(key),
    },
  };
  return { form, fields, browser, storage };
}

test('campaign label survives home-to-callback navigation without replacing the visitor answer or duplicating fields', () => {
  const home = attributionFixture('?src=fb_mouse_dec26&phone=do-not-capture');
  populateCampaignSource(home.form, home.browser);
  populateCampaignSource(home.form, home.browser);
  assert.deepEqual(home.fields, [
    { name: 'leadSource', value: 'Friend or neighbor', type: 'select' },
    { type: 'hidden', name: 'source', value: 'fb_mouse_dec26' },
  ]);
  assert.equal(home.storage.size, 1);
  assert.equal([...home.storage.values()][0], 'fb_mouse_dec26');
  const callback = attributionFixture('', home.storage);
  populateCampaignSource(callback.form, callback.browser);
  assert.equal(callback.fields[1].value, 'fb_mouse_dec26');
  callback.browser.location.search = '?src=ig_mouse_dec26';
  populateCampaignSource(callback.form, callback.browser);
  assert.equal(callback.fields[1].value, 'ig_mouse_dec26');
  callback.browser.location.search = '?src=';
  populateCampaignSource(callback.form, callback.browser);
  assert.equal(callback.fields[1].value, '');
  assert.equal(callback.storage.size, 0);
});

test('storage restrictions retain current campaign and do not prevent an untagged form from working', () => {
  const f = attributionFixture('?src=fb_mouse_dec26');
  Object.defineProperty(f.browser, 'sessionStorage', { get() { throw new Error('Storage blocked'); } });
  populateCampaignSource(f.form, f.browser);
  assert.equal(f.fields[1].value, 'fb_mouse_dec26');
  f.browser.location.search = '';
  assert.doesNotThrow(() => populateCampaignSource(f.form, f.browser));
  assert.equal(f.fields[1].value, '');
});

test('attribution is bounded and assigned as a value, with no fields invented for untagged visits', () => {
  const f = attributionFixture();
  populateCampaignSource(f.form, f.browser);
  assert.equal(f.fields.length, 1);
  f.browser.location.search = '?src=' + encodeURIComponent('<b>campaign</b>\n' + 'x'.repeat(200));
  populateCampaignSource(f.form, f.browser);
  assert.equal(f.fields[1].value.length, 120);
  assert.equal(f.fields[1].value.includes('\n'), false);
  assert.equal(f.fields[1].innerHTML, undefined);
});

test('Google and Meta failure isolation; events contain no callback values', () => {
  const google = [], meta = [];
  trackAcceptedCallback({ gtag: (...args) => google.push(args), fbq: (...args) => meta.push(args) });
  assert.deepEqual(google, [['event', 'generate_lead', { contact_method: 'callback_form' }]]);
  assert.deepEqual(meta, [['track', 'Lead']]);
  trackAcceptedCallback({ gtag() { throw new Error('Blocked'); }, fbq: (...args) => meta.push(args) });
  assert.equal(meta.length, 2);
  assert.doesNotThrow(() => trackAcceptedCallback({ fbq() { throw new Error('Blocked'); } }));
  assert.doesNotThrow(() => trackAcceptedCallback({}));
});

test('a failed request sends no Lead, a successful retry sends one, and a repeated accepted submission is ignored', async () => {
  const meta = [], google = [];
  const browser = { fbq: (...args) => meta.push(args), gtag: (...args) => google.push(args) };
  let requests = 0, accepted = false;
  const button = { disabled: false, textContent: 'Request a free callback' };
  const form = {
    action: 'https://formspree.io/f/xgopwvey', hidden: false,
    reportValidity: () => true, querySelector: () => button,
    setAttribute() {}, addEventListener() {},
  };
  const status = { dataset: {}, textContent: '' }, success = { hidden: true, focus() {} };
  const submit = initContactForm(form, status, success, {
    fetcher: async () => { requests++; return { ok: accepted, status: accepted ? 200 : 500 }; },
    makeData: () => new Map([['firstName', 'Private name'], ['phone', '555-0100'], ['message', 'Private message']]),
    onSuccess: () => trackAcceptedCallback(browser),
  });
  const event = { preventDefault() {} };
  await submit(event);
  assert.deepEqual(meta, []);
  assert.deepEqual(google, []);
  accepted = true;
  await submit(event);
  await submit(event);
  assert.equal(requests, 2);
  assert.deepEqual(meta, [['track', 'Lead']]);
  assert.equal(google.length, 1);
  assert.equal(success.hidden, false);
});
