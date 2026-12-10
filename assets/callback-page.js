import { initContactForm } from './contact-form.js?v=20261210-meta';
import { populateCampaignSource, trackAcceptedCallback } from './lead-measurement.js?v=20261210-meta';
const contactForm = document.getElementById('contactForm');
populateCampaignSource(contactForm);
initContactForm(contactForm, document.getElementById('form-status'), document.getElementById('formSuccess'), {
  onSuccess: trackAcceptedCallback
});
