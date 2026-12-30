// Formulaire de la LP droit routier (/audience/) (même code que crpc/form.js). Chaque demande part à deux endroits, en parallèle :
//  1. webhook n8n → mail ; il répond 200 seulement une fois le mail envoyé ;
//  2. Supabase, table `leads` : archive (clé anon = insertion seule).
// La confirmation s'affiche seulement si le mail est parti. Le message libre (faits pénaux
// possibles) part par mail et n'est PAS stocké dans Supabase.
(() => {
  'use strict';
  const form = document.getElementById('formulaire');
  if (!form) return;
  const etat = form.querySelector('.etat');
  const bouton = form.querySelector('button[type="submit"]');
  const merci = document.getElementById('merci');
  const SOURCE = 'claro-avocat';
  const N8N = 'https://n8n.srv1293539.hstgr.cloud/webhook/claro-avocat';
  const SUPABASE = 'https://pnaizymghnhvhzwzitja.supabase.co/rest/v1/leads';
  // Clé publique par conception, protégée par la RLS (insertion seule)
  const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBuYWl6eW1naG5odmh6d3ppdGphIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkzNDY4ODAsImV4cCI6MjA5NDkyMjg4MH0.5ZB4NPx7t4glHTdlimC9QCVGDMkEwPvPP4o8fotyG_4';
  const SUIVI = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
  const suivi = {};
  const url = new URLSearchParams(location.search);
  SUIVI.forEach((k) => { const v = url.get(k); if (v) suivi[k] = v.slice(0, 500); });

  const identifiant = () => 'LEAD-' + [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();

  // Format E.164 exigé par le suivi avancé des conversions Google (numéros français par défaut)
  const e164 = (tel) => {
    let n = tel.replace(/[^\d+]/g, '');
    if (n.startsWith('00')) n = '+' + n.slice(2);
    if (n.startsWith('0') && n.length === 10) return '+33' + n.slice(1);
    return /^[1-9]\d{8}$/.test(n) ? '+33' + n : n;
  };

  const envoyer = async (adresse, donnees, entetes) => {
    try {
      const r = await fetch(adresse, {
        method: 'POST', keepalive: true, signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json', ...entetes }, body: JSON.stringify(donnees)
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return true;
    } catch (e) {
      console.error('Envoi impossible :', new URL(adresse).hostname, e.message);
      return false;
    }
  };

  const lead_id = identifiant(); // le même en cas de nouvel essai, pour repérer un doublon
  bouton.disabled = false; // désactivé dans le HTML : sans script, rien ne part

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    etat.textContent = '';
    if (form.elements.website.value || bouton.disabled) return; // champ piège rempli = robot
    if (!form.reportValidity()) return;

    const d = Object.fromEntries(new FormData(form));
    const date = new Date();
    const page = location.origin + location.pathname;
    const base = { source: SOURCE, nom: d.nom.trim(), email: d.email.trim(), telephone: d.telephone.trim() };
    const libelle = bouton.textContent;
    bouton.disabled = true;
    bouton.textContent = 'Envoi en cours…';

    const [mail] = await Promise.all([
      envoyer(N8N, {
        ...base, lead_id, page, message: d.message,
        situation: 'Droit routier (audience), à recontacter par ' + (d.contact_preference === 'email' ? 'e-mail' : 'téléphone'),
        date_heure: date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' }),
        date_iso: date.toISOString(), ...suivi
      }),
      envoyer(SUPABASE, {
        ...base,
        metadata: { lead_id, situation: 'droit-routier-audience', contact_preference: d.contact_preference, consent: d.consent === 'oui', page, ...suivi }
      }, { apikey: ANON, Authorization: 'Bearer ' + ANON })
    ]);

    bouton.disabled = false;
    bouton.textContent = libelle;
    if (!mail) {
      etat.textContent = 'L’envoi n’a pas abouti. Réessayez dans un instant, ou appelez le cabinet au 01 89 16 34 12.';
      return;
    }
    // Conversion lue par GTM. Pas de page « merci » : l'URL claro-avocat.fr/merci déclenche déjà d'autres conversions.
    (window.dataLayer = window.dataLayer || []).push({ event: 'lead_envoye', lead_id, email: base.email, phone: e164(base.telephone) });
    form.hidden = true;
    merci.hidden = false;
    merci.focus({ preventScroll: true });
    merci.scrollIntoView({ block: 'center' });
  });
})();
