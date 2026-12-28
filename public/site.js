const menuToggle = document.getElementById('menuToggle');
const mainNav = document.getElementById('mainNav');
if (menuToggle && mainNav) {
  menuToggle.addEventListener('click', function () {
    const open = mainNav.classList.toggle('open');
    menuToggle.setAttribute('aria-expanded', String(open));
  });
  mainNav.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', function () {
      mainNav.classList.remove('open');
      menuToggle.setAttribute('aria-expanded', 'false');
    });
  });
}
const year = document.getElementById('year');
if (year) year.textContent = String(new Date().getFullYear());

const quoteForm = document.getElementById('quoteForm');
const formNote = document.getElementById('formNote');
if (quoteForm) {
  quoteForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    const button = quoteForm.querySelector('button[type="submit"]');
    const label = button.querySelector('.submit-label');
    const original = label.textContent;
    const formData = new FormData(quoteForm);
    const payload = {};
    formData.forEach(function (value, key) { payload[key] = String(value).trim(); });
    button.disabled = true;
    label.textContent = 'Sending enquiry...';
    formNote.textContent = 'Submitting your request securely...';
    try {
      const response = await fetch('/api/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'We could not submit your enquiry. Please try again.');
      quoteForm.reset();
      formNote.textContent = 'Thank you. Your enquiry has been received by AIRVOX. Our team can review the details and contact you.';
      label.textContent = 'Enquiry received ✓';
    } catch (error) {
      formNote.textContent = error.message || 'Something went wrong. Please email info@airvoxlogistics.co.in.';
      label.textContent = original;
    } finally {
      button.disabled = false;
      if (label.textContent === 'Enquiry received ✓') {
        window.setTimeout(function () { label.textContent = original; }, 3500);
      }
    }
  });
}