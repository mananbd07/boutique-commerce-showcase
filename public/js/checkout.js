(function (window, document) {
  'use strict';

  let currentSubtotal = 0;
  let currentShippingAmountPaise = 0;
  let currentTotalPaise = 0;
  let configuredCodAdvancePaise = 20000; // Default ₹200 (in paise)
  let checkoutSelectedRating = 5;
  let authenticatedCustomer = null;

  function showGateAlert(msg, isError = true) {
    const el = document.getElementById('gateAuthAlert');
    if (!el) return;
    el.textContent = msg;
    el.className = isError
      ? 'p-3 rounded-xl text-xs font-medium bg-red-50 border border-red-200 text-red-800'
      : 'p-3 rounded-xl text-xs font-medium bg-emerald-50 border border-emerald-200 text-emerald-800';
    el.classList.remove('hidden');
  }

  function hideGateAlert() {
    const el = document.getElementById('gateAuthAlert');
    if (el) el.classList.add('hidden');
  }

  async function checkCheckoutAuth() {
    const authBar = document.getElementById('checkoutAuthBar');
    const authGate = document.getElementById('checkoutAuthGateCard');
    const nameSpan = document.getElementById('checkoutAuthName');
    const phoneSpan = document.getElementById('checkoutAuthPhone');

    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      const data = await res.json().catch(() => null);

      if (res.ok && data?.authenticated && data.customer) {
        authenticatedCustomer = data.customer;

        if (authGate) authGate.classList.add('hidden');
        if (authBar) authBar.classList.remove('hidden');
        if (nameSpan) nameSpan.textContent = authenticatedCustomer.name;
        if (phoneSpan) phoneSpan.textContent = `+91 ${authenticatedCustomer.phone}`;

        // Auto-fill checkout fields if empty
        const nameInput = document.getElementById('customerName');
        const phoneInput = document.getElementById('phone');
        const emailInput = document.getElementById('email');

        if (nameInput && !nameInput.value) nameInput.value = authenticatedCustomer.name;
        if (phoneInput && !phoneInput.value) phoneInput.value = authenticatedCustomer.phone;
        if (emailInput && !emailInput.value && authenticatedCustomer.email) {
          emailInput.value = authenticatedCustomer.email;
        }
      } else {
        authenticatedCustomer = null;
        if (authBar) authBar.classList.add('hidden');
        if (authGate) authGate.classList.remove('hidden');
      }
    } catch {
      authenticatedCustomer = null;
      if (authBar) authBar.classList.add('hidden');
      if (authGate) authGate.classList.remove('hidden');
    }
  }

  function initCheckoutAuth() {
    const tabSignup = document.getElementById('gateTabSignup');
    const tabLogin = document.getElementById('gateTabLogin');
    const formSignup = document.getElementById('gateSignupForm');
    const formLogin = document.getElementById('gateLoginForm');
    const switchBtn = document.getElementById('checkoutSwitchAccountBtn');

    if (tabSignup && tabLogin && formSignup && formLogin) {
      tabSignup.addEventListener('click', function () {
        hideGateAlert();
        tabSignup.className = 'flex-1 py-2 text-xs font-semibold text-accent border-b-2 border-accent transition';
        tabLogin.className = 'flex-1 py-2 text-xs font-semibold text-ink/50 hover:text-ink transition';
        formSignup.classList.remove('hidden');
        formLogin.classList.add('hidden');
      });

      tabLogin.addEventListener('click', function () {
        hideGateAlert();
        tabLogin.className = 'flex-1 py-2 text-xs font-semibold text-accent border-b-2 border-accent transition';
        tabSignup.className = 'flex-1 py-2 text-xs font-semibold text-ink/50 hover:text-ink transition';
        formLogin.classList.remove('hidden');
        formSignup.classList.add('hidden');
      });
    }

    formSignup?.addEventListener('submit', async function (e) {
      e.preventDefault();
      hideGateAlert();

      const name = (document.getElementById('gate_name')?.value || '').trim();
      const phone = (document.getElementById('gate_phone')?.value || '').trim();
      const email = (document.getElementById('gate_email')?.value || '').trim();
      const password = (document.getElementById('gate_password')?.value || '').trim();

      if (!name || name.length < 2) {
        showGateAlert('Please enter your full name (at least 2 characters).');
        return;
      }
      if (!phone) {
        showGateAlert('Please enter a valid 10-digit Indian mobile number.');
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showGateAlert('Please enter a valid email address.');
        return;
      }
      if (!password || password.length < 6) {
        showGateAlert('Password must be at least 6 characters.');
        return;
      }

      const btn = document.getElementById('gateSignupSubmitBtn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Creating account...';
      }

      try {
        const res = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, phone, email, password }),
        });
        const data = await res.json().catch(() => null);

        if (res.ok && data?.ok && data.customer) {
          showGateAlert('Account created successfully! Proceeding to delivery details...', false);
          setTimeout(() => {
            checkCheckoutAuth();
          }, 400);
        } else {
          showGateAlert(data?.error || 'Failed to create account.');
        }
      } catch {
        showGateAlert('Network error during signup.');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Create Account & Proceed to Checkout';
        }
      }
    });

    formLogin?.addEventListener('submit', async function (e) {
      e.preventDefault();
      hideGateAlert();

      const identifier = (document.getElementById('gate_loginId')?.value || '').trim();
      const password = (document.getElementById('gate_loginPwd')?.value || '').trim();

      if (!identifier) {
        showGateAlert('Please enter your mobile number or email.');
        return;
      }
      if (!password) {
        showGateAlert('Please enter your password.');
        return;
      }

      const btn = document.getElementById('gateLoginSubmitBtn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Signing in...';
      }

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier, password }),
        });
        const data = await res.json().catch(() => null);

        if (res.ok && data?.ok && data.customer) {
          showGateAlert('Signed in successfully!', false);
          setTimeout(() => {
            checkCheckoutAuth();
          }, 400);
        } else {
          showGateAlert(data?.error || 'Invalid credentials.');
        }
      } catch {
        showGateAlert('Network error during login.');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Sign In & Proceed to Checkout';
        }
      }
    });

    switchBtn?.addEventListener('click', async function () {
      try {
        await fetch('/api/auth/logout', { method: 'POST' });
      } catch {
        // ignore
      }
      authenticatedCustomer = null;
      checkCheckoutAuth();
    });

    checkCheckoutAuth();
  }

  function sanitizePhone(raw) {
    let clean = String(raw || '').trim().replace(/[\s\-\(\)\.]/g, '');
    if (clean.startsWith('+91')) {
      clean = clean.slice(3);
    } else if (clean.startsWith('91') && clean.length === 12) {
      clean = clean.slice(2);
    } else if (clean.startsWith('0') && clean.length === 11) {
      clean = clean.slice(1);
    }
    return clean;
  }

  function getSelectedPaymentMode() {
    const checked = document.querySelector('input[name="payment_mode"]:checked');
    return checked ? checked.value : 'cod';
  }

  function getSelectedShippingMethod() {
    const checked = document.querySelector('input[name="shipping_method"]:checked');
    return checked ? checked.value : 'standard';
  }

  function updateShippingCards() {
    const selected = getSelectedShippingMethod();
    const options = document.querySelectorAll('.shipping-option');
    options.forEach(function (option) {
      const radio = option.querySelector('input[name="shipping_method"]');
      if (radio && radio.value === selected) {
        option.classList.remove('border-beige/80', 'bg-white/50');
        option.classList.add('border-accent', 'bg-blush/20');
      } else {
        option.classList.remove('border-accent', 'bg-blush/20');
        option.classList.add('border-beige/80', 'bg-white/50');
      }
    });
  }

  function formatPrice(paise) {
    if (typeof window.formatPrice === 'function') {
      return window.formatPrice(paise);
    }
    return `₹${Math.round((Number(paise) || 0) / 100)}`;
  }

  function updatePaymentCards() {
    const selected = getSelectedPaymentMode();
    const options = document.querySelectorAll('.payment-option');
    options.forEach(function (option) {
      const radio = option.querySelector('input[name="payment_mode"]');
      if (radio && radio.value === selected) {
        option.classList.remove('border-beige/80', 'bg-white/50');
        option.classList.add('border-accent', 'bg-blush/20');
      } else {
        option.classList.remove('border-accent', 'bg-blush/20');
        option.classList.add('border-beige/80', 'bg-white/50');
      }
    });

    const submitBtnText = document.getElementById('submitBtnText');
    const advanceRow = document.getElementById('advanceRow');
    const codDueRow = document.getElementById('codDueRow');
    const summaryAdvance = document.getElementById('summaryAdvance');
    const summaryCodDue = document.getElementById('summaryCodDue');

    const grandTotalPaise = currentTotalPaise || currentSubtotal;

    if (selected === 'online') {
      if (advanceRow) advanceRow.classList.add('hidden');
      if (codDueRow) codDueRow.classList.add('hidden');
      if (submitBtnText) {
        submitBtnText.textContent = `Proceed to Pay ${formatPrice(grandTotalPaise)}`;
      }
    } else {
      // COD mode
      const codAdvance = Math.min(configuredCodAdvancePaise, grandTotalPaise);
      const codDue = Math.max(0, grandTotalPaise - codAdvance);

      if (codAdvance > 0) {
        if (advanceRow) {
          advanceRow.classList.remove('hidden');
          if (summaryAdvance) summaryAdvance.textContent = formatPrice(codAdvance);
        }
        if (codDueRow) {
          codDueRow.classList.remove('hidden');
          if (summaryCodDue) summaryCodDue.textContent = formatPrice(codDue);
        }
        if (submitBtnText) {
          submitBtnText.textContent = `Pay ${formatPrice(codAdvance)} Advance & Confirm COD`;
        }
      } else {
        if (advanceRow) advanceRow.classList.add('hidden');
        if (codDueRow) codDueRow.classList.add('hidden');
        if (submitBtnText) {
          submitBtnText.textContent = 'Place Order (Cash on Delivery)';
        }
      }
    }
  }

  function showErrorBanner(message) {
    const banner = document.getElementById('checkoutError');
    const textEl = document.getElementById('checkoutErrorText');
    if (!banner || !textEl) return;

    textEl.textContent = message;
    banner.classList.remove('hidden');
    banner.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function hideErrorBanner() {
    const banner = document.getElementById('checkoutError');
    if (banner) banner.classList.add('hidden');
  }

  function setFieldError(fieldId, errorMsg) {
    const errEl = document.getElementById(`err_${fieldId}`);
    const inputEl = document.getElementById(fieldId);
    if (errEl) {
      if (errorMsg) {
        errEl.textContent = errorMsg;
        errEl.classList.remove('hidden');
      } else {
        errEl.classList.add('hidden');
        errEl.textContent = '';
      }
    }
    if (inputEl) {
      if (errorMsg) {
        inputEl.classList.add('border-red-400', 'bg-red-50/30');
      } else {
        inputEl.classList.remove('border-red-400', 'bg-red-50/30');
      }
    }
  }

  function clearAllFieldErrors() {
    ['customerName', 'phone', 'email', 'address', 'city', 'pincode'].forEach(function (id) {
      setFieldError(id, '');
    });
  }

  function setButtonLoading(loading) {
    const btn = document.getElementById('submitOrderBtn');
    const spinner = document.getElementById('submitSpinner');
    const textEl = document.getElementById('submitBtnText');
    if (!btn) return;

    if (loading) {
      btn.disabled = true;
      if (spinner) spinner.classList.remove('hidden');
      if (textEl) textEl.textContent = 'Processing order...';
    } else {
      btn.disabled = false;
      if (spinner) spinner.classList.add('hidden');
      updatePaymentCards();
    }
  }

  function renderSummary() {
    const cart = typeof window.getCart === 'function' ? window.getCart() : [];
    const emptyCard = document.getElementById('emptyCartCard');
    const content = document.getElementById('checkoutContent');
    const itemsList = document.getElementById('summaryItemsList');
    const subtotalEl = document.getElementById('summarySubtotal');
    const totalEl = document.getElementById('summaryTotal');
    const countEl = document.getElementById('summaryItemCount');

    if (!cart.length) {
      if (emptyCard) emptyCard.classList.remove('hidden');
      if (content) content.classList.add('hidden');
      return;
    }

    if (emptyCard) emptyCard.classList.add('hidden');
    if (content) content.classList.remove('hidden');

    let total = 0;
    let itemCount = 0;

    if (itemsList) {
      itemsList.innerHTML = cart
        .map(function (item) {
          const lineTotal = item.price * item.quantity;
          total += lineTotal;
          itemCount += item.quantity;

          const img = typeof window.imageUrl === 'function' ? window.imageUrl(item.image) : (item.image || '');
          const priceStr = formatPrice(lineTotal);
          const unitPriceStr = formatPrice(item.price);
          const name = typeof window.escapeHtml === 'function' ? window.escapeHtml(item.name) : item.name;
          const size = typeof window.escapeHtml === 'function' ? window.escapeHtml(item.size) : item.size;

          return `
            <div class="flex items-center gap-3 py-2 border-b border-beige/40 last:border-b-0">
              <img src="${img}" alt="${name}" class="w-14 h-16 object-cover rounded-xl bg-blush/30 shrink-0"
                   onerror="this.onerror=null;this.src=(window.PLACEHOLDER_IMAGE||'')">
              <div class="flex-1 min-w-0">
                <p class="text-sm font-medium text-ink truncate">${name}</p>
                <p class="text-xs text-ink/60 mt-0.5">Size: <span class="font-medium text-ink">${size || '—'}</span> &middot; Qty: ${item.quantity}</p>
                <p class="text-xs text-ink/50 mt-0.5">${unitPriceStr} each</p>
              </div>
              <div class="text-right">
                <span class="text-sm font-medium text-ink">${priceStr}</span>
              </div>
            </div>
          `;
        })
        .join('');
    }

    currentSubtotal = total;
    const formattedSubtotal = formatPrice(total);

    const totalQuantity = itemCount;
    const shippingMethod = getSelectedShippingMethod();
    const standardFeePaise = 8000 * totalQuantity;
    const expressFeePaise = 25000 * totalQuantity;

    const standardBadge = document.getElementById('standardShippingTotalBadge');
    const expressBadge = document.getElementById('expressShippingTotalBadge');
    if (standardBadge) standardBadge.textContent = formatPrice(standardFeePaise);
    if (expressBadge) expressBadge.textContent = formatPrice(expressFeePaise);

    currentShippingAmountPaise = shippingMethod === 'express' ? expressFeePaise : standardFeePaise;
    currentTotalPaise = currentSubtotal + currentShippingAmountPaise;

    const shippingBadge = document.getElementById('summaryShippingMethodBadge');
    const shippingFeeEl = document.getElementById('summaryShippingFee');
    if (shippingBadge) {
      shippingBadge.textContent = shippingMethod === 'express' ? 'Express (2-3 days)' : 'Standard (5-7 days)';
    }
    if (shippingFeeEl) {
      shippingFeeEl.textContent = formatPrice(currentShippingAmountPaise);
    }

    if (subtotalEl) subtotalEl.textContent = formattedSubtotal;
    if (totalEl) totalEl.textContent = formatPrice(currentTotalPaise);
    if (countEl) countEl.textContent = `${itemCount} item${itemCount === 1 ? '' : 's'}`;

    updateShippingCards();
    updatePaymentCards();
  }

  function setupStarPicker() {
    const starContainer = document.getElementById('checkoutStarPicker');
    if (!starContainer) return;

    const stars = Array.from(starContainer.querySelectorAll('.checkout-star'));

    function highlightStars(rating) {
      stars.forEach(function (star) {
        const starRating = Number(star.getAttribute('data-rating')) || 0;
        if (starRating <= rating) {
          star.classList.remove('opacity-30');
          star.classList.add('text-amber-400');
        } else {
          star.classList.add('opacity-30');
          star.classList.remove('text-amber-400');
        }
      });
    }

    stars.forEach(function (star) {
      star.addEventListener('click', function () {
        const rating = Number(this.getAttribute('data-rating')) || 5;
        checkoutSelectedRating = rating;
        highlightStars(rating);
      });
    });

    highlightStars(checkoutSelectedRating);
  }

  async function submitOptionalReview(customerName, orderRef) {
    const commentEl = document.getElementById('checkoutReviewComment');
    const comment = commentEl ? commentEl.value.trim() : '';
    if (!comment) return;

    try {
      await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reviewer_name: customerName,
          rating: checkoutSelectedRating,
          comment: comment,
          order_ref: orderRef,
        }),
      });
    } catch (e) {
      console.warn('[checkout] Review submit failed (non-blocking):', e);
    }
  }

  async function handleOrderSubmission(event) {
    if (event) event.preventDefault();

    hideErrorBanner();
    clearAllFieldErrors();

    const cart = typeof window.getCart === 'function' ? window.getCart() : [];
    if (!cart.length) {
      showErrorBanner('Your cart is empty. Please add items before checking out.');
      return;
    }

    if (!authenticatedCustomer) {
      showErrorBanner('Please sign up or log in above before placing your order.');
      const gateCard = document.getElementById('checkoutAuthGateCard');
      if (gateCard) {
        gateCard.classList.remove('hidden');
        gateCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    // Read form inputs
    const nameInput = document.getElementById('customerName');
    const phoneInput = document.getElementById('phone');
    const emailInput = document.getElementById('email');
    const addressInput = document.getElementById('address');
    const cityInput = document.getElementById('city');
    const pincodeInput = document.getElementById('pincode');

    const customerName = (nameInput ? nameInput.value : '').trim();
    const rawPhone = (phoneInput ? phoneInput.value : '').trim();
    const cleanPhone = sanitizePhone(rawPhone);
    const email = (emailInput ? emailInput.value : '').trim();
    const address = (addressInput ? addressInput.value : '').trim();
    const city = (cityInput ? cityInput.value : '').trim();
    const pincode = (pincodeInput ? pincodeInput.value : '').trim();
    const paymentMode = getSelectedPaymentMode();

    let hasError = false;

    if (!customerName) {
      setFieldError('customerName', 'Please enter your full name');
      hasError = true;
    }

    if (!cleanPhone || !/^[6-9]\d{9}$/.test(cleanPhone)) {
      setFieldError('phone', 'Please enter a valid 10-digit Indian mobile number');
      hasError = true;
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFieldError('email', 'Please enter a valid email address');
      hasError = true;
    }

    if (!address) {
      setFieldError('address', 'Please enter your delivery address');
      hasError = true;
    }

    if (!city) {
      setFieldError('city', 'Please enter your city');
      hasError = true;
    }

    if (!pincode || !/^\d{6}$/.test(pincode)) {
      setFieldError('pincode', 'Please enter a valid 6-digit postal pincode');
      hasError = true;
    }

    if (hasError) {
      showErrorBanner('Please fill in all required fields accurately.');
      return;
    }

    // Build items payload (Strict Rule 3: send only productId, size, quantity - NO prices)
    const itemsPayload = cart.map(function (item) {
      return {
        productId: item.productId,
        size: item.size,
        quantity: item.quantity,
      };
    });

    const requestBody = {
      customer_name: customerName,
      phone: cleanPhone,
      email: email || undefined,
      address: address,
      city: city,
      pincode: pincode,
      payment_mode: paymentMode,
      shipping_method: getSelectedShippingMethod(),
      items: itemsPayload,
    };

    setButtonLoading(true);

    try {
      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(requestBody),
      });

      let data = null;
      try {
        data = await response.json();
      } catch {
        // Fallback for non-JSON response
      }

      if (!response.ok) {
        setButtonLoading(false);
        const errorMsg = data && data.error ? data.error : `Order failed (${response.status}). Please try again.`;
        showErrorBanner(errorMsg);
        return;
      }

      // If Razorpay payment is required (either Online full payment or COD ₹200 advance)
      if (data.requires_razorpay) {
        if (typeof window.Razorpay !== 'function') {
          setButtonLoading(false);
          showErrorBanner('Payment gateway failed to load. Please verify your connection or try again.');
          return;
        }

        const isCodAdvance = paymentMode === 'cod';
        const modalDescription = isCodAdvance
          ? `₹${Math.round(data.amount_to_pay / 100)} COD Advance for Order ${data.order_ref}`
          : `Order ${data.order_ref}`;

        const rzpOptions = {
          key: data.razorpay_key_id,
          amount: data.amount_to_pay,
          currency: data.currency || 'INR',
          name: 'packingtoprofit',
          description: modalDescription,
          order_id: data.razorpay_order_id,
          prefill: {
            name: data.customer?.name || customerName,
            email: data.customer?.email || email || '',
            contact: data.customer?.phone || cleanPhone,
          },
          theme: {
            color: '#B5654A',
          },
          handler: function () {
            // STRICT RULE 4: Never mark order as paid from client-side.
            // Fire optional review non-blockingly, clear cart and redirect:
            submitOptionalReview(customerName, data.order_ref);
            localStorage.removeItem('boutique_cart');
            if (typeof window.renderCartCount === 'function') window.renderCartCount();
            window.location.href = `/order-confirmation.html?ref=${encodeURIComponent(data.order_ref)}&payment=verifying`;
          },
          modal: {
            ondismiss: function () {
              setButtonLoading(false);
              showErrorBanner('Payment was not completed. Your items are reserved for 15 minutes. You may try again.');
            },
          },
        };

        const rzp = new window.Razorpay(rzpOptions);

        rzp.on('payment.failed', function (resp) {
          setButtonLoading(false);
          const reason = resp?.error?.description || 'Payment was unsuccessful. Please try again.';
          showErrorBanner(reason);
        });

        rzp.open();
        return;
      }

      // Direct COD order (when advance requirement is 0)
      submitOptionalReview(customerName, data.order_ref);
      localStorage.removeItem('boutique_cart');
      if (typeof window.renderCartCount === 'function') window.renderCartCount();
      window.location.href = `/order-confirmation.html?ref=${encodeURIComponent(data.order_ref)}`;

    } catch (err) {
      setButtonLoading(false);
      console.error('[checkout] Request error:', err);
      showErrorBanner('Network error while processing checkout. Please check your internet connection.');
    }
  }

  async function fetchStoreSettings() {
    try {
      const res = await fetch('/api/settings', { cache: 'no-store' });
      if (res.ok) {
        const settings = await res.json();
        if (settings && settings.cod_advance_paise !== undefined) {
          configuredCodAdvancePaise = Number(settings.cod_advance_paise) || 0;
          updatePaymentCards();
        }
      }
    } catch (err) {
      console.warn('[checkout] Could not fetch settings:', err);
    }
  }

  function initCheckout() {
    initCheckoutAuth();
    renderSummary();
    setupStarPicker();
    fetchStoreSettings();

    if (typeof window.initGlobalSearch === 'function') {
      window.initGlobalSearch('#globalSearchInput', '#globalSearchDropdown');
    }

    const radios = document.querySelectorAll('input[name="payment_mode"]');
    radios.forEach(function (radio) {
      radio.addEventListener('change', updatePaymentCards);
    });

    const shippingRadios = document.querySelectorAll('input[name="shipping_method"]');
    shippingRadios.forEach(function (radio) {
      radio.addEventListener('change', function () {
        updateShippingCards();
        renderSummary();
      });
    });

    const submitBtn = document.getElementById('submitOrderBtn');
    if (submitBtn) {
      submitBtn.addEventListener('click', handleOrderSubmission);
    }

    const form = document.getElementById('checkoutForm');
    if (form) {
      form.addEventListener('submit', handleOrderSubmission);
    }

    // Input blur clear error
    ['customerName', 'phone', 'email', 'address', 'city', 'pincode'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', function () {
          setFieldError(id, '');
          hideErrorBanner();
        });
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCheckout);
  } else {
    initCheckout();
  }
})(window, document);
