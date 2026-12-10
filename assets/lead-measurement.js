const sourceKey = 'aboveall:campaign-source';
const cleanSource = value => typeof value === 'string'
  ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120)
  : '';

// Keep an ad's ?src= label through home -> callback navigation in the same tab.
// This works independently of Meta and never replaces the visitor's leadSource.
export function populateCampaignSource(form, browser = window) {
  if (!form) return;
  const params = new URLSearchParams(browser.location.search);
  let source = cleanSource(params.get('src'));
  try {
    if (params.has('src')) {
      if (source) browser.sessionStorage.setItem(sourceKey, source);
      else browser.sessionStorage.removeItem(sourceKey);
    } else {
      source = cleanSource(browser.sessionStorage.getItem(sourceKey));
    }
  } catch (_) { /* Storage restrictions must not stop a callback request. */ }

  let field = form.querySelector('input[type="hidden"][name="source"]');
  if (!source && !field) return;
  if (!field) {
    field = form.ownerDocument.createElement('input');
    field.type = 'hidden';
    field.name = 'source';
    form.appendChild(field);
  }
  field.value = source;
}

// Called only after Formspree accepts the request; no form values are sent here.
// Each provider is isolated so one blocked tracker cannot suppress the other.
export function trackAcceptedCallback(browser = window) {
  try { browser.gtag?.('event', 'generate_lead', { contact_method: 'callback_form' }); } catch (_) {}
  if (browser.navigator?.globalPrivacyControl === true) return;
  try { browser.fbq?.('track', 'Lead'); } catch (_) {}
}
