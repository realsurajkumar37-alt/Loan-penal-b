# Loan-penal-b
My website source code and project file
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
    return 'â‚¹' + val.toLocaleString('en-IN');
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

    $('langToggleBtn').textContent = currentLang === 'en' ? 'EN | à¤¹à¤¿à¤‚à¤¦à¥€' : 'à¤¹à¤¿à¤‚à¤¦à¥€ | EN';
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
    $('emiTenureDisplay').textContent = `${N} ${currentLang === 'hi' ? 'à¤®à¤¹à¥€à¤¨à¥‡' : 'Months'}`;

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
      adminLenderSelect.innerHTML = '<option value="Pending Partner Assignment">Pending Partner Assignment</option>';
      partnerLenders.forEach((l) => {
        const opt = document.createElement('option');
        opt.value = l.name;
        opt.textContent = l.name;
        adminLenderSelect.appendChild(opt);
      });
    } catch (err) {
      console.error('Failed to load lenders:', err);
    }
  }

  $('loanApplicationForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = $('applyFormFeedback');
    feedback.className = 'hidden';

    const payload = {
      loan_type: $('appLoanType').value,
      preferred_lender: $('appPrefLender').value,
      requested_amount: Number($('appAmount').value),
      tenure_months: Number($('appTenure').value),
      full_name: $('appFullName').value.trim(),
      phone: $('appPhone').value.trim(),
      email: $('appEmail').value.trim(),
      city: $('appCity').value.trim(),
      state: $('appState').value.trim(),
      employment_type: $('appEmployment').value,
      monthly_income: Number($('appIncome').value),
      purpose: $('appPurpose').value.trim(),
      consent: $('appConsent').checked
    };

    try {
      const data = await apiFetch('/api/applications', {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      feedback.className = 'rounded-xl p-4 text-sm bg-emerald-50 border border-emerald-200 text-emerald-900';
      feedback.innerHTML = `
        <p class="font-bold">Application Submitted Successfully!</p>
        <p class="mt-1">Your Tracking ID: <strong class="text-blue-900 select-all">${escapeHtml(data.tracking_id)}</strong></p>
        <p class="text-xs mt-1 text-emerald-800">Save this Tracking ID to check status anytime. Final loan approval is subject to partner lender verification.</p>
      `;

      $('trackIdInput').value = data.tracking_id;
      $('trackPhoneInput').value = payload.phone;

      $('loanApplicationForm').reset();
      prefillLoggedInUserForm();

      if (currentUser && currentUser.role === 'customer') {
        loadCustomerApplications();
      } else if (currentUser && currentUser.role === 'admin') {
        loadAdminDashboard();
      }
    } catch (err) {
      feedback.className = 'rounded-xl p-4 text-sm bg-red-50 border border-red-200 text-red-800';
      feedback.textContent = err.message;
    }
  });

  $('trackForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const resultBox = $('trackResult');
    resultBox.classList.add('hidden');

    const trackingId = $('trackIdInput').value.trim().toUpperCase();
    const phone = $('trackPhoneInput').value.trim();

    try {
      const data = await apiFetch(
        `/api/applications/track?trackingId=${encodeURIComponent(trackingId)}&phone=${encodeURIComponent(phone)}`
      );
      const app = data.application;

      resultBox.classList.remove('hidden');
      resultBox.innerHTML = `
        <div class="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <p class="text-xs text-slate-500 font-semibold">Tracking ID</p>
            <p class="font-extrabold text-blue-950">${escapeHtml(app.tracking_id)}</p>
          </div>
          <span class="px-2.5 py-1 rounded-full text-xs font-bold border ${statusBadgeClass(app.status)}">
            ${escapeHtml(app.status)}
          </span>
        </div>
        <div class="grid grid-cols-2 gap-2 text-xs text-slate-700">
          <div><span class="text-slate-500">Applicant:</span> <strong>${escapeHtml(app.full_name)}</strong></div>
          <div><span class="text-slate-500">Loan Type:</span> <strong>${escapeHtml(app.loan_type)}</strong></div>
          <div><span class="text-slate-500">Amount:</span> <strong>${formatINR(app.requested_amount)}</strong></div>
          <div><span class="text-slate-500">Tenure:</span> <strong>${escapeHtml(app.tenure_months)} mo</strong></div>
          <div class="col-span-2"><span class="text-slate-500">Assigned Partner:</span> <strong>${escapeHtml(app.assigned_lender || 'Pending')}</strong></div>
          <div class="col-span-2 bg-blue-50 p-2.5 rounded-lg text-blue-950 mt-1">
            <span class="font-bold">Remarks:</span> ${escapeHtml(app.admin_remarks)}
          </div>
          <div class="col-span-2 text-[11px] text-slate-400">Last Updated: ${formatDate(app.updated_at)}</div>
        </div>
      `;
    } catch (err) {
      resultBox.classList.remove('hidden');
      resultBox.innerHTML = `<p class="text-xs font-semibold text-red-600">${escapeHtml(err.message)}</p>`;
    }
  });

  function openAuthModal(tab = 'login') {
    $('authModal').classList.remove('hidden');
    switchAuthTab(tab);
  }

  function closeAuthModal() {
    $('authModal').classList.add('hidden');
    $('loginError').classList.add('hidden');
    $('registerError').classList.add('hidden');
  }

  function switchAuthTab(tab) {
    const isLogin = tab === 'login';
    $('loginForm').classList.toggle('hidden', !isLogin);
    $('registerForm').classList.toggle('hidden', isLogin);
    $('authTabLogin').className = isLogin
      ? 'flex-1 py-2 rounded-lg text-sm font-bold bg-blue-600 text-white'
      : 'flex-1 py-2 rounded-lg text-sm font-bold text-blue-800';
    $('authTabRegister').className = !isLogin
      ? 'flex-1 py-2 rounded-lg text-sm font-bold bg-blue-600 text-white'
      : 'flex-1 py-2 rounded-lg text-sm font-bold text-blue-800';
  }

  $('openLoginBtn').addEventListener('click', () => openAuthModal('login'));
  $('openRegisterBtn').addEventListener('click', () => openAuthModal('register'));
  $('mobileLoginBtn').addEventListener('click', () => {
    $('mobileMenu').classList.add('hidden');
    openAuthModal('login');
  });
  $('mobileRegisterBtn').addEventListener('click', () => {
    $('mobileMenu').classList.add('hidden');
    openAuthModal('register');
  });
  $('closeAuthModal').addEventListener('click', closeAuthModal);
  $('authTabLogin').addEventListener('click', () => switchAuthTab('login'));
  $('authTabRegister').addEventListener('click', () => switchAuthTab('register'));

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('loginError');
    errEl.classList.add('hidden');
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: $('loginIdentifier').value.trim(),
          password: $('loginPassword').value
        })
      });
      closeAuthModal();
      $('loginForm').reset();
      setUserSession(data.user);
      $('portalSection').scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  $('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('registerError');
    errEl.classList.add('hidden');
    try {
      const data = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          full_name: $('regName').value.trim(),
          email: $('regEmail').value.trim(),
          phone: $('regPhone').value.trim(),
          password: $('regPassword').value
        })
      });
      closeAuthModal();
      $('registerForm').reset();
      setUserSession(data.user);
      $('portalSection').scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  $('logoutBtn').addEventListener('click', async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setUserSession(null);
  });

  $('openPortalBtn').addEventListener('click', () => {
    $('portalSection').scrollIntoView({ behavior: 'smooth' });
  });

  function prefillLoggedInUserForm() {
    if (!currentUser) return;
    if (!$('appFullName').value) $('appFullName').value = currentUser.full_name || '';
    if (!$('appEmail').value) $('appEmail').value = currentUser.email || '';
    if (!$('appPhone').value && /^[6-9]\d{9}$/.test(currentUser.phone || '')) {
      $('appPhone').value = currentUser.phone;
    }
  }

  function setUserSession(user) {
    currentUser = user;
    const isLoggedIn = Boolean(user);

    $('authHeaderArea').classList.toggle('hidden', isLoggedIn);
    $('authHeaderArea').classList.toggle('sm:flex', !isLoggedIn);
    $('mobileAuthBtns').classList.toggle('hidden', isLoggedIn);

    $('userHeaderArea').classList.toggle('hidden', !isLoggedIn);
    $('userHeaderArea').classList.toggle('flex', isLoggedIn);

    $('portalSection').classList.toggle('hidden', !isLoggedIn);

    if (!isLoggedIn) {
      $('customerDashboard').classList.add('hidden');
      $('adminDashboard').classList.add('hidden');
      return;
    }

    $('headerUserName').textContent =
      user.role === 'admin' ? `Admin: ${user.full_name}` : `${user.full_name.split(' ')[0]}'s Portal`;

    prefillLoggedInUserForm();

    if (user.role === 'admin') {
      $('customerDashboard').classList.add('hidden');
      $('adminDashboard').classList.remove('hidden');
      loadAdminDashboard();
    } else {
      $('adminDashboard').classList.add('hidden');
      $('customerDashboard').classList.remove('hidden');
      loadCustomerApplications();
    }
  }

  async function loadCustomerApplications() {
    const container = $('customerAppsContainer');
    container.innerHTML = '<p class="text-sm text-slate-500">Loading your applications...</p>';
    try {
      const data = await apiFetch('/api/customer/applications');
      const apps = data.applications || [];

      if (apps.length === 0) {
        container.innerHTML =
          '<p class="text-sm text-slate-600 bg-blue-50 p-4 rounded-xl">You have not submitted any loan applications yet. Use the form below to apply!</p>';
        return;
      }

      container.innerHTML = apps
        .map(
          (a) => `
          <div class="border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-blue-300 transition">
            <div class="space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-extrabold text-blue-950">${escapeHtml(a.tracking_id)}</span>
                <span class="px-2.5 py-0.5 rounded-full text-xs font-bold border ${statusBadgeClass(a.status)}">
                  ${escapeHtml(a.status)}
                </span>
              </div>
              <p class="text-sm font-semibold text-slate-800">
                ${escapeHtml(a.loan_type)} â€¢ ${formatINR(a.requested_amount)} (${escapeHtml(a.tenure_months)} Months)
              </p>
              <p class="text-xs text-slate-600">
                <strong>Partner Lender:</strong> ${escapeHtml(a.assigned_lender || 'Pending')}
              </p>
              <p class="text-xs text-blue-800 bg-blue-50 px-2.5 py-1 rounded-lg inline-block mt-1">
                ${escapeHtml(a.admin_remarks)}
              </p>
            </div>
            <div class="text-xs text-slate-500 sm:text-right">
              <p>Applied: ${formatDate(a.created_at)}</p>
              <p>Updated: ${formatDate(a.updated_at)}</p>
            </div>
          </div>
        `
        )
        .join('');
    } catch (err) {
      container.innerHTML = `<p class="text-sm text-red-600">${escapeHtml(err.message)}</p>`;
    }
  }

  $('tabAdminApps').addEventListener('click', () => {
    $('adminAppsView').classList.remove('hidden');
    $('adminCustomersView').classList.add('hidden');
    $('tabAdminApps').className = 'px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-bold';
    $('tabAdminCustomers').className = 'px-4 py-2 rounded-lg bg-blue-50 text-blue-800 text-sm font-bold';
  });

  $('tabAdminCustomers').addEventListener('click', () => {
    $('adminAppsView').classList.add('hidden');
    $('adminCustomersView').classList.remove('hidden');
    $('tabAdminCustomers').className = 'px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-bold';
    $('tabAdminApps').className = 'px-4 py-2 rounded-lg bg-blue-50 text-blue-800 text-sm font-bold';
    loadAdminCustomers();
  });

  $('adminRefreshBtn').addEventListener('click', loadAdminDashboard);
  $('adminStatusFilter').addEventListener('change', loadAdminApplications);
  $('adminSearchInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadAdminApplications();
  });

  async function loadAdminDashboard() {
    await Promise.all([loadAdminStats(), loadAdminApplications()]);
  }

  async function loadAdminStats() {
    try {
      const data = await apiFetch('/api/admin/stats');
      const s = data.stats;
      $('adminStatsGrid').innerHTML = `
        <div class="bg-blue-50 rounded-2xl p-4 border border-blue-100">
          <p class="text-xs font-bold text-blue-700">Total Applications</p>
          <p class="text-2xl font-extrabold text-blue-950 mt-1">${s.total_applications}</p>
        </div>
        <div class="bg-amber-50 rounded-2xl p-4 border border-amber-100">
          <p class="text-xs font-bold text-amber-700">Active Pipeline</p>
          <p class="text-2xl font-extrabold text-amber-950 mt-1">${s.active_pipeline}</p>
        </div>
        <div class="bg-emerald-50 rounded-2xl p-4 border border-emerald-100">
          <p class="text-xs font-bold text-emerald-700">Approved Loans</p>
          <p class="text-2xl font-extrabold text-emerald-950 mt-1">${s.approved_applications}</p>
        </div>
        <div class="bg-slate-50 rounded-2xl p-4 border border-slate-200">
          <p class="text-xs font-bold text-slate-600">Registered Customers</p>
          <p class="text-2xl font-extrabold text-slate-900 mt-1">${s.total_customers}</p>
        </div>
      `;
    } catch (err) {
      console.error('Admin stats error:', err);
    }
  }

  async function loadAdminApplications() {
    const listEl = $('adminAppsList');
    const search = encodeURIComponent($('adminSearchInput').value.trim());
    const status = encodeURIComponent($('adminStatusFilter').value);

    try {
      const data = await apiFetch(`/api/admin/applications?search=${search}&status=${status}`);
      cachedAdminApps = data.applications || [];

      if (cachedAdminApps.length === 0) {
        listEl.innerHTML = '<p class="text-sm text-slate-500 py-4">No applications found.</p>';
        return;
      }

      listEl.innerHTML = `
        <table class="w-full text-left border-collapse text-xs sm:text-sm">
          <thead>
            <tr class="border-b border-slate-200 text-slate-500 text-xs uppercase">
              <th class="py-3 pr-3">Tracking ID</th>
              <th class="py-3 pr-3">Applicant</th>
              <th class="py-3 pr-3">Loan & Amount</th>
              <th class="py-3 pr-3">Income / Type</th>
              <th class="py-3 pr-3">Partner Lender</th>
              <th class="py-3 pr-3">Status</th>
              <th class="py-3">Action</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${cachedAdminApps
              .map(
                (a) => `
              <tr class="hover:bg-blue-50/40">
                <td class="py-3 pr-3 font-bold text-blue-950 whitespace-nowrap">${escapeHtml(a.tracking_id)}</td>
                <td class="py-3 pr-3">
                  <div class="font-bold text-slate-800">${escapeHtml(a.full_name)}</div>
                  <div class="text-xs text-slate-500">${escapeHtml(a.phone)} â€¢ ${escapeHtml(a.city)}</div>
                </td>
                <td class="py-3 pr-3">
                  <div class="font-semibold">${escapeHtml(a.loan_type)}</div>
                  <div class="text-xs text-blue-700 font-bold">${formatINR(a.requested_amount)} (${a.tenure_months}m)</div>
                </td>
                <td class="py-3 pr-3 text-xs">
                  <div>${formatINR(a.monthly_income)}/mo</div>
                  <div class="text-slate-500">${escapeHtml(a.employment_type)}</div>
                </td>
                <td class="py-3 pr-3 text-xs font-medium text-slate-700">${escapeHtml(a.assigned_lender || 'Pending')}</td>
                <td class="py-3 pr-3">
                  <span class="px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${statusBadgeClass(a.status)}">
                    ${escapeHtml(a.status)}
                  </span>
                </td>
                <td class="py-3">
                  <button type="button" data-edit-app="${a.id}" class="admin-edit-btn px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold hover:bg-blue-700">
                    Manage
                  </button>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `;

      listEl.querySelectorAll('.admin-edit-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.getAttribute('data-edit-app'));
          const appObj = cachedAdminApps.find((x) => x.id === id);
          if (appObj) openAdminEditModal(appObj);
        });
      });
    } catch (err) {
      listEl.innerHTML = `<p class="text-sm text-red-600">${escapeHtml(err.message)}</p>`;
    }
  }

  async function loadAdminCustomers() {
    const el = $('adminCustomersView');
    try {
      const data = await apiFetch('/api/admin/customers');
      const customers = data.customers || [];

      if (customers.length === 0) {
        el.innerHTML = '<p class="text-sm text-slate-500 py-4">No registered customers yet.</p>';
        return;
      }

      el.innerHTML = `
        <table class="w-full text-left border-collapse text-xs sm:text-sm">
          <thead>
            <tr class="border-b border-slate-200 text-slate-500 text-xs uppercase">
              <th class="py-3 pr-3">Name</th>
              <th class="py-3 pr-3">Email</th>
              <th class="py-3 pr-3">Mobile</th>
              <th class="py-3 pr-3">Applications</th>
              <th class="py-3">Joined</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${customers
              .map(
                (c) => `
              <tr class="hover:bg-blue-50/40">
                <td class="py-3 pr-3 font-bold text-slate-800">${escapeHtml(c.full_name)}</td>
                <td class="py-3 pr-3 text-slate-600">${escapeHtml(c.email)}</td>
                <td class="py-3 pr-3 font-semibold">${escapeHtml(c.phone)}</td>
                <td class="py-3 pr-3"><span class="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 font-bold text-xs">${c.application_count}</span></td>
                <td class="py-3 text-xs text-slate-500">${formatDate(c.created_at)}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `;
    } catch (err) {
      el.innerHTML = `<p class="text-sm text-red-600">${escapeHtml(err.message)}</p>`;
    }
  }

  function openAdminEditModal(appObj) {
    $('adminEditAppId').value = appObj.id;
    $('adminEditTrackingLabel').textContent = `${appObj.tracking_id} â€” ${appObj.full_name} (${appObj.loan_type})`;
    $('adminEditStatus').value = appObj.status;
    $('adminEditLender').value = appObj.assigned_lender || 'Pending Partner Assignment';
    $('adminEditRemarks').value = appObj.admin_remarks || '';
    $('adminEditModal').classList.remove('hidden');
  }

  $('closeAdminEditModal').addEventListener('click', () => {
    $('adminEditModal').classList.add('hidden');
  });

  $('adminEditForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('adminEditAppId').value;
    try {
      await apiFetch(`/api/admin/applications/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: $('adminEditStatus').value,
          assigned_lender: $('adminEditLender').value,
          admin_remarks: $('adminEditRemarks').value.trim()
        })
      });
      $('adminEditModal').classList.add('hidden');
      loadAdminDashboard();
    } catch (err) {
      alert(err.message);
    }
  });

  async function init() {
    applyLanguage(currentLang);
    calculateEMI();
    await loadPartnerLenders();
    try {
      const data = await apiFetch('/api/auth/me');
      setUserSession(data.user || null);
    } catch {
      setUserSession(null);
    }
  }

  init();
})();
