(() => {
  let currentLang = localStorage.getItem('mudra_lang') || 'en';
  let currentUser = null;
  let partnerLenders = [];
  let cachedAdminApps = [];

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function formatINR(num) {
    const val = Number(num) || 0;
    return '₹' + val.toLocaleString('en-IN');
  }

  function formatDate(iso) {
    if (!iso) return '-';
    const d = new Date(iso.replace(' ', 'T') + (iso.includes('Z') ? '' : 'Z'));
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function statusBadgeClass(status) {
    switch (status) {
      case 'Approved':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      case 'Rejected':
        return 'bg-red-100 text-red-800 border-red-200';
      case 'Forwarded to Partner Lender':
        return 'bg-sky-100 text-sky-800 border-sky-200';
      case 'Under Review':
        return 'bg-amber-100 text-amber-800 border-amber-200';
      default:
        return 'bg-blue-100 text-blue-800 border-blue-200';
    }
  }

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Request failed.');
    }
    return data;
  }

  function applyLanguage(lang) {
    currentLang = lang === 'hi' ? 'hi' : 'en';
    localStorage.setItem('mudra_lang', currentLang);
    document.documentElement.lang = currentLang;

    const dict = window.MUDRA_I18N?.[currentLang] || window.MUDRA_I18N.en;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (dict[key]) {
        el.textContent = dict[key];
      }
    });

    $('langToggleBtn').textContent = currentLang === 'en' ? 'EN | हिंदी' : 'हिंदी | EN';
  }

  $('langToggleBtn').addEventListener('click', () => {
    applyLanguage(currentLang === 'en' ? 'hi' : 'en');
    calculateEMI();
  });

  $('mobileMenuBtn').addEventListener('click', () => {
    $('mobileMenu').classList.toggle('hidden');
  });

  $('mobileMenu').querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => $('mobileMenu').classList.add('hidden'));
  });

  function calculateEMI() {
    const P = Number($('emiAmountSlider').value);
    const annualRate = Number($('emiRateSlider').value);
    const N = Number($('emiTenureSlider').value);

    const r = annualRate / 12 / 100;
    const emi = r === 0 ? P / N : (P * r * Math.pow(1 + r, N)) / (Math.pow(1 + r, N) - 1);
    const totalPayable = emi * N;
    const totalInterest = totalPayable - P;

    $('emiAmountDisplay').textContent = formatINR(P);
    $('emiRateDisplay').textContent = `${annualRate}%`;
    $('emiTenureDisplay').textContent = `${N} ${currentLang === 'hi' ? 'महीने' : 'Months'}`;

    $('emiMonthlyResult').textContent = formatINR(Math.round(emi));
    $('emiPrincipalResult').textContent = formatINR(P);
    $('emiInterestResult').textContent = formatINR(Math.round(totalInterest));
    $('emiTotalResult').textContent = formatINR(Math.round(totalPayable));
  }

  ['emiAmountSlider', 'emiRateSlider', 'emiTenureSlider'].forEach((id) => {
    $(id).addEventListener('input', calculateEMI);
  });

  document.querySelectorAll('.select-loan-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const loanType = btn.getAttribute('data-select-loan');
      $('appLoanType').value = loanType;
      document.getElementById('apply').scrollIntoView({ behavior: 'smooth' });
      $('appAmount').focus();
    });
  });

  async function loadPartnerLenders() {
    try {
      const data = await apiFetch('/api/lenders');
      partnerLenders = data.lenders || [];

      $('partnersGrid').innerHTML = partnerLenders
        .map(
          (l) => `
          <div class="bg-blue-50/40 rounded-2xl p-5 border border-blue-100 flex flex-col justify-between">
            <div>
              <span class="inline-block px-2.5 py-1 rounded-md bg-blue-100 text-blue-800 text-[11px] font-bold mb-2">
                ${escapeHtml(l.lender_type)}
              </span>
              <h3 class="font-extrabold text-blue-950 text-lg">${escapeHtml(l.name)}</h3>
              <p class="text-[11px] text-slate-500 mt-0.5">${escapeHtml(l.rbi_reg_note)}</p>
              <div class="mt-4 space-y-1.5 text-xs text-slate-700 border-t border-blue-100 pt-3">
                <p><strong>Loans:</strong> ${escapeHtml(l.specialties)}</p>
                <p><strong>Indicative ROI:</strong> ${escapeHtml(l.indicative_roi)}</p>
                <p><strong>Processing Fee:</strong> ${escapeHtml(l.processing_fee)}</p>
                <p><strong>Max Limit:</strong> ${escapeHtml(l.max_amount)}</p>
              </div>
            </div>
          </div>
        `
        )
        .join('');

      const prefSelect = $('appPrefLender');
      prefSelect.innerHTML = '<option value="Auto-Match Best Partner">Auto-Match Best Partner</option>';
      partnerLenders.forEach((l) => {
        const opt = document.createElement('option');
        opt.value = l.name;
        opt.textContent = l.name;
        prefSelect.appendChild(opt);
      });

      const adminLenderSelect = $('adminEditLender');
      adminLende