// Meta Pixel: explicit page views, phone-link clicks and accepted callback requests.
// Respect a browser's Global Privacy Control signal before loading Meta.
(() => {
  if (navigator.globalPrivacyControl === true || window.aboveAllMetaInitialized) return;
  window.aboveAllMetaInitialized = true;

  // Meta's base loader. The pixel ID is a public identifier, not a credential.
  !function(f,b,e,v,n,t,s)
  {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
  n.callMethod.apply(n,arguments):n.queue.push(arguments)};
  if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
  n.queue=[];t=b.createElement(e);t.async=!0;
  t.src=v;s=b.getElementsByTagName(e)[0];
  s.parentNode.insertBefore(t,s)}(window, document,'script',
  'https://connect.facebook.net/en_US/fbevents.js');

  // Manual events only: do not automatically inspect button or form metadata.
  window.fbq.disablePushState = true;
  window.fbq('set', 'autoConfig', false, '2438338576696095');
  window.fbq('init', '2438338576696095');
  window.fbq('track', 'PageView');

  // A Contact is a phone-link click, not confirmation that a call connected.
  document.addEventListener('click', event => {
    if (navigator.globalPrivacyControl === true) return;
    const link = event.target?.closest?.('a[href^="tel:"]');
    if (!link) return;
    try { window.fbq?.('track', 'Contact'); } catch (_) {}
  });
})();
