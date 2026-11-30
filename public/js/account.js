(function (window, document) {
  'use strict';

  function byId(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, function (m) {
      const entities = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };
      return entities[m];
    });
  }

  function formatPriceInr(paise) {
    const rupees = Math.round((Number(paise) || 0) / 100);
    return `₹${rupees.toLocaleString('en-IN')}`;
  }

  function resolveImageUrl(key) {
    if (!key || typeof key !== 'string') return '/logo.png';
    const cleanKey = key.trim().replace(/^\/+/, '');
    if (!cleanKey) return '/logo.png';
    return `/images/${cleanKey}`;
  }

  // Auth alert messages
  function showAuthAlert(msg, type = 'error') {
    const errEl = byId('authErrorAlert');
    const succEl = byId('authSuccessAlert');
    if (type === 'error' && errEl) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
      if (succEl) succEl.classList.add('hidden');
    } else if (type === 'success' && succEl) {
      succEl.textContent = msg;
      succEl.classList.remove('hidden');
      if (errEl) errEl.classList.add('hidden');
    }
  }

  function clearAuthAlerts() {
    const errEl = byId('authErrorAlert');
    const succEl = byId('authSuccessAlert');
    if (errEl) errEl.classList.add('hidden');
    if (succEl) succEl.classList.add('hidden');
  }

  // Tab switching
  function initAuthTabs() {
    const tabLogin = byId('tabLoginBtn');
    const tabSignup = byId('tabSignupBtn');
    const formLogin = byId('loginForm');
    const formSignup = byId('signupForm');

    if (tabLogin && tabSignup && formLogin && formSignup) {
      tabLogin.addEventListener('click', function () {
        clearAuthAlerts();
        tabLogin.className =
          'flex-1 py-2.5 text-xs font-semibold text-accent border-b-2 border-accent transition';
        tabSignup.className =
          'flex-1 py-2.5 text-xs font-semibold text-ink/50 hover:text-ink transition';
        formLogin.classList.remove('hidden');
        formSignup.classList.add('hidden');
      });

      tabSignup.addEventListener('click', function () {
        clearAuthAlerts();
        tabSignup.className =
          'flex-1 py-2.5 text-xs font-semibold text-accent border-b-2 border-accent transition';
        tabLogin.className =
          'flex-1 py-2.5 text-xs font-semibold text-ink/50 hover:text-ink transition';
        formSignup.classList.remove('hidden');
        formLogin.classList.add('hidden');
      });
    }

    // Login submit
    formLogin?.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearAuthAlerts();
      const identifier = (byId('loginIdentifier')?.value || '').trim();
      const password = (byId('loginPassword')?.value || '').trim();

      if (!identifier) {
        showAuthAlert('Please enter your mobile number or email address.');
        return;
      }
      if (!password) {
        showAuthAlert('Please enter your password.');
        return;
      }

      const submitBtn = byId('loginSubmitBtn');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Signing in...';
      }

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier, password }),
        });
        const data = await res.json().catch(() => null);

        if (res.ok && data?.ok && data.customer) {
          showAuthAlert('Login successful! Loading your orders...', 'success');
          setTimeout(() => {
            initAccountPortal();
          }, 400);
        } else {
          showAuthAlert(data?.error || 'Invalid credentials. Please try again.');
        }
      } catch {
        showAuthAlert('Network error during login. Please check your connection.');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Sign In to Account';
        }
      }
    });

    // Signup submit
    formSignup?.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearAuthAlerts();
      const name = (byId('signupName')?.value || '').trim();
      const phone = (byId('signupPhone')?.value || '').trim();
      const email = (byId('signupEmail')?.value || '').trim();
      const password = (byId('signupPassword')?.value || '').trim();

      if (!name || name.length < 2) {
        showAuthAlert('Please enter your full name (at least 2 characters).');
        return;
      }
      if (!phone) {
        showAuthAlert('Please enter a valid 10-digit Indian mobile number.');
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showAuthAlert('Please enter a valid email address.');
        return;
      }
      if (!password || password.length < 6) {
        showAuthAlert('Password must be at least 6 characters.');
        return;
      }

      const submitBtn = byId('signupSubmitBtn');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Creating account...';
      }

      try {
        const res = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, phone, email, password }),
        });
        const data = await res.json().catch(() => null);

        if (res.ok && data?.ok && data.customer) {
          showAuthAlert('Account created successfully! Loading portal...', 'success');
          setTimeout(() => {
            initAccountPortal();
          }, 400);
        } else {
          showAuthAlert(data?.error || 'Failed to create account. Please try again.');
        }
      } catch {
        showAuthAlert('Network error during sign up. Please try again.');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Create Account & Continue';
        }
      }
    });
  }

  // Render 4-step delivery progress bar
  function renderTimeline(status) {
    if (status === 'cancelled') {
      return `
        <div class="bg-red-50 border border-red-200/80 rounded-2xl p-3 flex items-center gap-2 text-xs text-red-800">
          <svg class="w-4 h-4 text-red-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
          <span class="font-semibold">Order Cancelled</span>
          <span class="text-red-700/70 text-[11px]">&middot; Any online payment will be refunded to the original payment source.</span>
        </div>
      `;
    }

    // Step index: 1: Placed, 2: Preparing, 3: Shipped, 4: Delivered
    let currentStep = 1;
    if (status === 'pending' || status === 'paid') {
      currentStep = 2;
    } else if (status === 'shipped') {
      currentStep = 3;
    } else if (status === 'delivered') {
      currentStep = 4;
    }

    const steps = [
      { num: 1, label: 'Order Placed' },
      { num: 2, label: 'Preparing' },
      { num: 3, label: 'Shipped' },
      { num: 4, label: 'Delivered' },
    ];

    const progressPct = ((currentStep - 1) / (steps.length - 1)) * 100;

    const stepNodes = steps.map((s) => {
      const isDone = s.num <= currentStep;
      const isCurrent = s.num === currentStep;

      const circleClass = isDone
        ? 'bg-accent text-white border-accent'
        : 'bg-white text-ink/40 border-beige';

      const labelClass = isCurrent
        ? 'text-accent font-semibold'
        : isDone
          ? 'text-ink font-medium'
          : 'text-ink/40 font-normal';

      return `
        <div class="flex flex-col items-center relative z-10">
          <div class="w-7 h-7 rounded-full border-2 ${circleClass} flex items-center justify-center text-xs transition shadow-sm">
            ${isDone ? (s.num < currentStep || currentStep === 4 ? '✓' : s.num) : s.num}
          </div>
          <span class="text-[11px] mt-1.5 text-center ${labelClass} whitespace-nowrap">${s.label}</span>
        </div>
      `;
    }).join('');

    return `
      <div class="py-2 px-1">
        <div class="relative flex items-center justify-between">
          <div class="absolute left-4 right-4 top-3.5 h-0.5 bg-beige/60 -z-0"></div>
          <div class="absolute left-4 top-3.5 h-0.5 bg-accent -z-0 transition-all duration-500" style="width: ${progressPct}%;"></div>
          ${stepNodes}
        </div>
      </div>
    `;
  }

  // Render an individual order card
  function renderOrderCard(order) {
    const formattedDate = order.created_at
      ? new Date(order.created_at).toLocaleDateString('en-IN', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      : 'Recent';

    const itemsHtml = (order.items || []).map((item) => {
      const imgSrc = resolveImageUrl(item.image_key);
      return `
        <div class="flex items-center gap-3.5 py-2.5 border-b border-beige/40 last:border-b-0 text-xs">
          <img src="${imgSrc}" alt="${escapeHtml(item.product_name)}"
               class="w-12 h-14 object-cover rounded-xl bg-blush/30 border border-beige shrink-0"
               onerror="this.onerror=null;this.src='/logo.png'">
          <div class="flex-1 min-w-0">
            <p class="font-medium text-ink truncate">${escapeHtml(item.product_name)}</p>
            <p class="text-[11px] text-ink/60 mt-0.5">
              Size: <strong class="text-ink">${escapeHtml(item.size)}</strong> &middot; Qty: ${item.quantity} &middot; ${formatPriceInr(item.price)} each
            </p>
          </div>
          <p class="font-semibold text-ink shrink-0">${formatPriceInr(item.price * item.quantity)}</p>
        </div>
      `;
    }).join('');

    const statusBadge =
      order.status === 'delivered'
        ? '<span class="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">Delivered</span>'
        : order.status === 'shipped'
          ? '<span class="bg-blue-100 text-blue-800 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">In Transit</span>'
          : order.status === 'cancelled'
            ? '<span class="bg-red-100 text-red-800 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">Cancelled</span>'
            : order.status === 'awaiting_payment'
              ? '<span class="bg-amber-100 text-amber-900 text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">Awaiting Advance</span>'
              : '<span class="bg-blush/80 text-ink text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">Confirmed</span>';

    const deliveryEstimate = order.delivery_estimate || '7 to 15 days';

    return `
      <div class="bg-white/80 backdrop-blur rounded-3xl border border-beige shadow-sm p-6 space-y-5">
        <!-- Order Header -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-beige/60 pb-4">
          <div>
            <div class="flex items-center gap-2.5">
              <span class="font-mono text-sm font-bold text-ink">${escapeHtml(order.order_ref)}</span>
              ${statusBadge}
              ${
                order.shipping_method === 'express'
                  ? '<span class="text-[10px] bg-accent/15 text-accent border border-accent/30 px-2 py-0.5 rounded-full font-semibold">Express Delivery</span>'
                  : '<span class="text-[10px] bg-cream border border-beige text-ink/70 px-2 py-0.5 rounded-full font-medium">Standard Delivery</span>'
              }
            </div>
            <p class="text-[11px] text-ink/60 mt-0.5">Placed on ${formattedDate}</p>
          </div>

          <div class="inline-flex items-center gap-2 bg-cream border border-beige px-3.5 py-1.5 rounded-full text-xs text-ink/80 self-start sm:self-auto shadow-sm">
            <svg class="w-4 h-4 text-accent shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
            <span>Estimated delivery: <strong>${escapeHtml(deliveryEstimate)}</strong></span>
          </div>
        </div>

        <!-- Visual 4-Step Progress Bar -->
        ${renderTimeline(order.status)}

        <!-- Tracking Note if present -->
        ${
          order.tracking_note
            ? `
          <div class="bg-blush/25 border border-beige/80 rounded-2xl p-3.5 text-xs text-ink/80 flex items-start gap-2.5">
            <svg class="w-4 h-4 text-accent shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
            <div>
              <p class="font-semibold text-ink">Courier &amp; Tracking Update:</p>
              <p class="mt-0.5 text-ink/80">${escapeHtml(order.tracking_note)}</p>
            </div>
          </div>
        `
            : ''
        }

        <!-- Items Ordered -->
        <div class="bg-cream/40 rounded-2xl p-4 border border-beige/60 space-y-1">
          <p class="font-semibold text-xs text-ink mb-1">Purchased Items:</p>
          ${itemsHtml}
        </div>

        <!-- Payment Breakdown & Delivery Address -->
        <div class="grid sm:grid-cols-2 gap-4 text-xs pt-1 border-t border-beige/40">
          <div class="space-y-1">
            <p class="font-semibold text-ink">Delivery Address:</p>
            <p class="text-ink/70 leading-relaxed">${escapeHtml(order.address)}, ${escapeHtml(order.city)} - ${escapeHtml(order.pincode)}</p>
          </div>

          <div class="sm:text-right space-y-1">
            <div class="flex sm:justify-end items-baseline gap-2">
              <span class="text-ink/60">Total Amount:</span>
              <span class="font-serif text-lg font-bold text-accent">${formatPriceInr(order.total_amount)}</span>
            </div>
            ${
              order.payment_mode === 'cod'
                ? `
                <p class="text-[11px] text-ink/70">
                  Cash on Delivery &middot; <span class="font-medium text-emerald-800">${formatPriceInr(order.advance_paid_amount)} paid online</span>
                </p>
                ${
                  order.cod_due_amount > 0
                    ? `<p class="text-[11px] text-ink/80 font-medium">Balance due on delivery: ${formatPriceInr(order.cod_due_amount)}</p>`
                    : ''
                }
              `
                : '<p class="text-[11px] text-emerald-800 font-medium">Prepaid in Full via Online Payment</p>'
            }
          </div>
        </div>
      </div>
    `;
  }

  // Load orders for authenticated customer
  async function loadCustomerOrders() {
    const listEl = byId('ordersList');
    const emptyEl = byId('noOrdersCard');
    if (!listEl) return;

    listEl.innerHTML = '<p class="text-xs text-ink/50 py-10 text-center">Fetching your orders...</p>';

    try {
      const res = await fetch('/api/customer/orders', { cache: 'no-store' });
      if (!res.ok) {
        listEl.innerHTML = '<p class="text-xs text-red-600 py-6 text-center">Failed to load orders. Please refresh.</p>';
        return;
      }
      const data = await res.json();
      const orders = data?.orders || [];

      if (orders.length === 0) {
        listEl.innerHTML = '';
        if (emptyEl) emptyEl.classList.remove('hidden');
        return;
      }

      if (emptyEl) emptyEl.classList.add('hidden');
      listEl.innerHTML = orders.map(renderOrderCard).join('');
    } catch {
      listEl.innerHTML = '<p class="text-xs text-red-600 py-6 text-center">Network error loading orders.</p>';
    }
  }

  // Check auth state & initialize portal
  async function initAccountPortal() {
    const loadingEl = byId('accountLoading');
    const authBox = byId('authContainer');
    const portalBox = byId('portalContainer');

    if (loadingEl) loadingEl.classList.remove('hidden');
    if (authBox) authBox.classList.add('hidden');
    if (portalBox) portalBox.classList.add('hidden');

    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      const data = await res.json().catch(() => null);

      if (loadingEl) loadingEl.classList.add('hidden');

      if (res.ok && data?.authenticated && data.customer) {
        // Customer is logged in!
        const cust = data.customer;
        const nameEl = byId('custNameDisplay');
        const phoneEl = byId('custPhoneDisplay');
        const emailEl = byId('custEmailDisplay');
        const avatarEl = byId('custAvatarInitial');

        if (nameEl) nameEl.textContent = cust.name;
        if (phoneEl) phoneEl.textContent = `+91 ${cust.phone}`;
        if (emailEl) emailEl.textContent = cust.email;
        if (avatarEl) avatarEl.textContent = (cust.name || 'C').charAt(0).toUpperCase();

        if (portalBox) portalBox.classList.remove('hidden');

        // Wire logout
        byId('logoutBtn')?.addEventListener('click', async function () {
          try {
            await fetch('/api/auth/logout', { method: 'POST' });
          } catch {
            // ignore
          }
          window.location.reload();
        });

        // Load customer orders
        await loadCustomerOrders();
      } else {
        // Customer is logged out
        if (authBox) authBox.classList.remove('hidden');
        initAuthTabs();
      }
    } catch {
      if (loadingEl) loadingEl.classList.add('hidden');
      if (authBox) authBox.classList.remove('hidden');
      initAuthTabs();
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    const yearEl = byId('currentYear');
    if (yearEl) yearEl.textContent = new Date().getFullYear();
    if (typeof window.initGlobalSearch === 'function') {
      window.initGlobalSearch('#globalSearchInput', '#globalSearchDropdown');
    }
    initAccountPortal();
  });
})(window, document);
