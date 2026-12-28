(function () {
  'use strict';

  // Lucide icons
  if (window.lucide) window.lucide.createIcons();

  // Mobile nav toggle
  var nav = document.getElementById('site-nav');
  var toggle = document.getElementById('nav-toggle');
  var toggleLabel = toggle ? toggle.querySelector('.visually-hidden') : null;
  function setNavOpen(isOpen) {
    nav.classList.toggle('is-open', isOpen);
    toggle.setAttribute('aria-expanded', String(isOpen));
    if (toggleLabel) toggleLabel.textContent = isOpen ? 'Fermer le menu' : 'Ouvrir le menu';
  }
  if (nav && toggle) {
    toggle.addEventListener('click', function () {
      setNavOpen(!nav.classList.contains('is-open'));
    });
    nav.querySelectorAll('.nav-links a').forEach(function (link) {
      link.addEventListener('click', function () {
        setNavOpen(false);
      });
    });
  }

  // Scroll reveal
  var reveal = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        reveal.unobserve(entry.target);
      }
    });
  }, { threshold: 0.15 });
  document.querySelectorAll('.reveal, .reveal-stagger').forEach(function (el) {
    reveal.observe(el);
  });
  // Safety net: force visibility if the observer ever fails to fire.
  setTimeout(function () {
    document.querySelectorAll('.reveal:not(.is-visible), .reveal-stagger:not(.is-visible)').forEach(function (el) {
      el.classList.add('is-visible');
    });
  }, 3000);

  // ---------- Formulaire ----------
  // Chaque lead part à deux endroits, en parallèle :
  //  1. webhook n8n → mail au cabinet. Il répond 200 seulement une fois le mail envoyé ;
  //  2. Supabase « Landing pages Clients », table `leads` : archive (anon = INSERT seul).
  // La confirmation s'affiche seulement si le mail est parti. Sinon le visiteur est invité à
  // appeler : un lead archivé que personne ne lit serait un lead perdu.
  // Le message libre (faits pénaux possibles) part par mail et n'est PAS stocké dans Supabase.
  var form = document.getElementById('contact-form');
  if (!form) return;

  var statusEl = document.getElementById('form-status');
  var SOURCE = 'claro-avocat';
  var PHONE_DISPLAY = '01 89 16 34 12';
  var N8N_WEBHOOK = 'https://n8n.srv1293539.hstgr.cloud/webhook/claro-avocat';
  var SUPABASE_URL = 'https://pnaizymghnhvhzwzitja.supabase.co';
  // Clé publique par conception, protégée par la RLS (insertion seule)
  var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBuYWl6eW1naG5odmh6d3ppdGphIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkzNDY4ODAsImV4cCI6MjA5NDkyMjg4MH0.5ZB4NPx7t4glHTdlimC9QCVGDMkEwPvPP4o8fotyG_4';
  var TRACKING_PARAMS = [
    'gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid',
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'
  ];

  var urlParams = new URLSearchParams(window.location.search);
  TRACKING_PARAMS.forEach(function (key) {
    var field = form.querySelector('input[type="hidden"][name="' + key + '"]');
    var value = urlParams.get(key);
    if (field && value) field.value = value.slice(0, 500);
  });

  function generateLeadId() {
    var bytes = window.crypto.getRandomValues(new Uint8Array(4));
    return 'LEAD-' + Array.from(bytes, function (b) {
      return b.toString(16).padStart(2, '0');
    }).join('').toUpperCase();
  }

  // Format E.164 exigé par le suivi avancé des conversions Google (numéros français par défaut)
  function toE164(phone) {
    var digits = (phone || '').replace(/[^\d+]/g, '');
    if (digits.startsWith('00')) digits = '+' + digits.slice(2);
    if (digits.startsWith('0') && digits.length === 10) return '+33' + digits.slice(1);
    if (/^[1-9]\d{8}$/.test(digits)) return '+33' + digits;
    return digits;
  }

  function postJson(url, payload, headers) {
    return fetch(url, {
      method: 'POST',
      keepalive: true,
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    }).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return true;
    }).catch(function (err) {
      console.error('Envoi du lead impossible :', new URL(url).hostname, err.message);
      return false;
    });
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    statusEl.textContent = '';

    // Champ piège rempli = robot : on ignore sans rien signaler
    if (form.elements.website.value) return;

    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    var data = Object.fromEntries(new FormData(form).entries());
    var leadId = generateLeadId();
    var now = new Date();
    var page = window.location.origin + window.location.pathname;
    var situation = form.elements.situation.selectedOptions[0].textContent.trim();
    var tracking = {};
    TRACKING_PARAMS.forEach(function (key) {
      if (data[key]) tracking[key] = data[key];
    });

    var button = form.querySelector('button[type="submit"]');
    var buttonLabel = button.textContent;
    button.disabled = true;
    button.textContent = 'Envoi en cours…';

    var results = await Promise.all([
      postJson(N8N_WEBHOOK, Object.assign({
        source: SOURCE,
        lead_id: leadId,
        nom: data.nom,
        email: data.email,
        telephone: data.telephone,
        situation: situation,
        message: data.message,
        page: page,
        date_heure: now.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' }),
        date_iso: now.toISOString()
      }, tracking)),
      postJson(SUPABASE_URL + '/rest/v1/leads', {
        source: SOURCE,
        nom: data.nom,
        email: data.email,
        telephone: data.telephone,
        metadata: Object.assign({
          lead_id: leadId,
          situation: data.situation,
          consent: data.consent === 'oui', // preuve RGPD
          page: page
        }, tracking)
      }, { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY })
    ]);

    button.disabled = false;
    button.textContent = buttonLabel;

    if (!results[0]) {
      statusEl.textContent = "L'envoi n'a pas abouti. Merci de réessayer dans un instant, ou d'appeler le cabinet au " + PHONE_DISPLAY + '.';
      return;
    }

    // Conversion lue par GTM. Nom volontairement unique : `form_submit` se déclenchait aussi
    // sur l'événement automatique gtm.formSubmit, donc sur des formulaires incomplets.
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: 'lead_envoye',
      lead_id: leadId,
      email: data.email,
      phone: toE164(data.telephone)
    });

    form.classList.add('is-submitted');
    var success = form.querySelector('.form-success');
    success.focus({ preventScroll: true });
    success.scrollIntoView({ block: 'center' }); // sinon caché sous l'en-tête fixe sur mobile
  });
})();
