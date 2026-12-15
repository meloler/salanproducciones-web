/* One consented GA4 signal per genuine activation of a dated ticket link. */
(function () {
  'use strict';
  if (window.salanTicketMeasurement === 'v1') return;
  window.salanTicketMeasurement = 'v1';
  const providers = new Map([
    ['tickety.es', 'tickety'], ['www.tickety.es', 'tickety'], ['venta.tickety.es', 'tickety'],
    ['tomaticket.es', 'tomaticket'], ['www.tomaticket.es', 'tomaticket'],
    ['tureservaonline.es', 'tureservaonline'], ['www.tureservaonline.es', 'tureservaonline'],
    ['auditorioalfredokraus.es', 'auditorio_alfredo_kraus'], ['www.auditorioalfredokraus.es', 'auditorio_alfredo_kraus'],
    ['ticketandroll.com', 'ticketandroll'], ['www.ticketandroll.com', 'ticketandroll'],
    ['aclamclub.cat', 'aclam'], ['www.aclamclub.cat', 'aclam'],
    ['culturalanzarote.sacatuentrada.es', 'cultura_lanzarote']
  ]);
  const locations = new Set(['home_card', 'agenda_card', 'tour_date', 'sticky', 'event_page', 'event_final']);
  const calendar = new Intl.DateTimeFormat('en-CA', {timeZone: 'Atlantic/Canary', year: 'numeric', month: '2-digit', day: '2-digit'});
  function consented() {
    try { return localStorage.getItem('salan_consent') === 'all'; } catch (_) { return false; }
  }
  function today() {
    const parts = Object.fromEntries(calendar.formatToParts(new Date()).map(({type, value}) => [type, value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }
  function track(event) {
    if (!event.isTrusted || event.defaultPrevented || !((event.type === 'click' && event.button === 0) || (event.type === 'auxclick' && event.button === 1)) || !consented()) return;
    const link = event.target?.closest?.('a[data-salan-ticket][href]');
    if (!link || link.hasAttribute('download') || link.closest('[aria-disabled="true"], [inert]')) return;
    const {salanTicket: concert_id, salanDate: event_date, salanLocation: button_location, salanArtist, salanCity} = link.dataset;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(concert_id) || concert_id.length > 100 || !/^\d{4}-\d{2}-\d{2}$/.test(event_date || '') || event_date < today() || !locations.has(button_location)) return;
    const page_language = (document.documentElement.lang || '').toLowerCase().split('-')[0];
    if (!['es', 'en', 'de'].includes(page_language)) return;
    try {
      const url = new URL(link.href);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
      const ticket_provider = providers.get(url.hostname);
      if (!ticket_provider) return;
      const payload = {event: 'salan_ticket_outbound_v1', concert_id, event_date, ticket_provider, button_location, page_language,
        artist: (salanArtist || '').slice(0, 100), event_city: (salanCity || '').slice(0, 100)};
      if (Array.isArray(window.dataLayer)) window.dataLayer.push(payload);
    } catch (_) { /* Measurement must not affect navigation. */ }
  }
  // Register on document before async GTM link-click listeners so "Wait for Tags" preventDefault() on same-tab links does not drop the signal.
  document.addEventListener('click', track);
  document.addEventListener('auxclick', track);
  // If tags are already loaded, reload after saving a rejection so they cannot keep running on this document.
  document.addEventListener('DOMContentLoaded', function () {
    document.getElementById('ck-accept-necessary')?.addEventListener('click', function () {
      setTimeout(function () {
        if (document.getElementById('salan-gtm') && !consented()) window.location.reload();
      }, 0);
    });
  });
})();
