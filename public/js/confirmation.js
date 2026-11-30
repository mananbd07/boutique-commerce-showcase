(function (window, document) {
  'use strict';

  let currentOrder = null;
  let pollInterval = null;
  let confirmSelectedRating = 5;

  function getQueryParam(name) {
    const params = new URLSearchParams(window.location.search);
    return (params.get(name) || '').trim();
  }

  function getStatusBadgeConfig(order) {
    const status = order.status;
    const paymentMode = order.payment_mode;
    const advancePaid = Number(order.advance_paid_amount) || 0;

    switch (status) {
      case 'paid':
        return {
          label: paymentMode === 'cod' ? 'COD Confirmed (Advance Paid)' : 'Paid & Confirmed',
          classes: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
          title: 'Order Confirmed!',
          subtitle: 'Your payment was successfully verified. Your order is confirmed.',
        };
      case 'awaiting_payment':
        return {
          label: paymentMode === 'cod' ? 'Awaiting ₹200 COD Advance' : 'Awaiting Payment',
          classes: 'bg-amber-100 text-amber-900 border border-amber-200',
          title: paymentMode === 'cod' ? 'Awaiting COD Advance' : 'Order Received',
          subtitle: paymentMode === 'cod'
            ? 'We are verifying your ₹200 advance payment to confirm your Cash on Delivery order.'
            : 'We are awaiting payment confirmation for your order.',
        };
      case 'shipped':
        return {
          label: 'Shipped',
          classes: 'bg-blue-100 text-blue-800 border border-blue-200',
          title: 'Your order is on the way!',
          subtitle: 'Your items have been carefully packaged and shipped.',
        };
      case 'delivered':
        return {
          label: 'Delivered',
          classes: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
          title: 'Order Delivered',
          subtitle: 'Your package has been delivered. We hope you love your pieces!',
        };
      case 'cancelled':
        return {
          label: 'Cancelled',
          classes: 'bg-rose-100 text-rose-800 border border-rose-200',
          title: 'Order Cancelled',
          subtitle: 'This order was cancelled. Any reserved stock has been released.',
        };
      case 'pending':
      default:
        if (paymentMode === 'cod') {
          const advText = advancePaid > 0 ? ` (₹${Math.round(advancePaid / 100)} Advance Paid)` : '';
          return {
            label: `COD Confirmed${advText}`,
            classes: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
            title: 'Thank you for your order!',
            subtitle: advancePaid > 0
              ? `Your Cash on Delivery order is confirmed. Remaining balance of ${formatPriceSafe(order.cod_due_amount)} is payable in cash upon delivery.`
              : 'Your Cash on Delivery order has been recorded and will be prepared shortly.',
          };
        }
        return {
          label: 'Order Received',
          classes: 'bg-amber-100 text-amber-900 border border-amber-200',
          title: 'Thank you for your order!',
          subtitle: 'Your order has been recorded and will be prepared shortly.',
        };
    }
  }

  function formatPriceSafe(paise) {
    if (typeof window.formatPrice === 'function') {
      return window.formatPrice(paise);
    }
    return `₹${Math.round((Number(paise) || 0) / 100)}`;
  }

  function buildSummaryText(order) {
    const storeName = order.store?.name || 'packingtoprofit';
    const statusCfg = getStatusBadgeConfig(order);
    const paymentLabel = order.payment_mode === 'cod' ? 'Cash on Delivery (₹200 Advance)' : 'Online Payment (Razorpay)';

    const lines = [
      `*Order Receipt — ${storeName}*`,
      `Order Reference: ${order.order_ref}`,
      `Date: ${order.created_at ? new Date(order.created_at).toLocaleDateString('en-IN') : 'Recent'}`,
      `Status: ${statusCfg.label}`,
      `Payment: ${paymentLabel}`,
      '',
      `*Customer & Delivery:*`,
      `Name: ${order.customer_name}`,
      `Phone: ${order.phone}`,
    ];

    if (order.email) {
      lines.push(`Email: ${order.email}`);
    }

    lines.push(`Address: ${order.address}, ${order.city} - ${order.pincode}`);
    lines.push('');
    lines.push(`*Items Ordered:*`);

    (order.items || []).forEach(function (item) {
      const lineTotal = formatPriceSafe(item.price * item.quantity);
      lines.push(`• ${item.product_name} (Size: ${item.size || '—'}) x ${item.quantity} - ${lineTotal}`);
    });

    lines.push('');
    const shippingLabel = order.shipping_method === 'express' ? 'Express Delivery (2–3 days)' : 'Standard Delivery (5–7 days)';
    lines.push(`Shipping: ${shippingLabel} - ${formatPriceSafe(order.shipping_amount || 0)}`);
    lines.push(`*Total Amount: ${formatPriceSafe(order.total_amount)}*`);

    if (order.payment_mode === 'cod') {
      if (order.advance_paid_amount > 0) {
        lines.push(`Advance Paid Online: ${formatPriceSafe(order.advance_paid_amount)}`);
        lines.push(`Balance Due on Delivery: ${formatPriceSafe(order.cod_due_amount)}`);
      } else if (order.cod_advance_required > 0) {
        lines.push(`Advance Required: ${formatPriceSafe(order.cod_advance_required)}`);
        lines.push(`Balance Due on Delivery: ${formatPriceSafe(order.cod_due_amount)}`);
      }
    }

    lines.push('');
    lines.push(`Thank you for shopping with ${storeName}!`);

    return lines.join('\n');
  }

  function renderOrder(order) {
    currentOrder = order;

    const loadingState = document.getElementById('loadingState');
    const errorState = document.getElementById('errorState');
    const orderContent = document.getElementById('orderContent');

    if (loadingState) loadingState.classList.add('hidden');
    if (errorState) errorState.classList.add('hidden');
    if (orderContent) orderContent.classList.remove('hidden');

    // Header info
    const statusCfg = getStatusBadgeConfig(order);
    const titleEl = document.getElementById('orderTitle');
    const subtitleEl = document.getElementById('orderSubtitle');
    const refDisplay = document.getElementById('orderRefDisplay');
    const badgeEl = document.getElementById('orderStatusBadge');

    if (titleEl) titleEl.textContent = statusCfg.title;
    if (subtitleEl) subtitleEl.textContent = statusCfg.subtitle;
    if (refDisplay) refDisplay.textContent = order.order_ref;
    if (badgeEl) {
      badgeEl.textContent = statusCfg.label;
      badgeEl.className = `px-3.5 py-1.5 rounded-full text-xs font-semibold uppercase tracking-wider ${statusCfg.classes}`;
    }

    // Customer & delivery
    const nameEl = document.getElementById('customerNameDisplay');
    const phoneEl = document.getElementById('phoneDisplay');
    const emailEl = document.getElementById('emailDisplay');
    const emailRow = document.getElementById('emailRow');
    const addressEl = document.getElementById('addressDisplay');

    if (nameEl) nameEl.textContent = order.customer_name;
    if (phoneEl) phoneEl.textContent = order.phone;
    if (order.email) {
      if (emailEl) emailEl.textContent = order.email;
      if (emailRow) emailRow.classList.remove('hidden');
    } else if (emailRow) {
      emailRow.classList.add('hidden');
    }
    if (addressEl) {
      addressEl.textContent = `${order.address}\n${order.city} - ${order.pincode}`;
    }

    // Payment summary
    const modeEl = document.getElementById('paymentModeDisplay');
    const dateEl = document.getElementById('orderDateDisplay');
    const totalEl = document.getElementById('orderTotalDisplay');
    const advanceRow = document.getElementById('advancePaidDisplayRow');
    const advanceDisplay = document.getElementById('advancePaidDisplay');
    const codDueRow = document.getElementById('codDueDisplayRow');
    const codDueDisplay = document.getElementById('codDueDisplay');

    if (modeEl) {
      modeEl.textContent = order.payment_mode === 'cod'
        ? 'Cash on Delivery (₹200 Online Advance)'
        : 'Online Payment (Razorpay)';
    }
    if (dateEl) {
      dateEl.textContent = order.created_at ? new Date(order.created_at).toLocaleString('en-IN') : 'Just now';
    }
    if (totalEl) {
      totalEl.textContent = formatPriceSafe(order.total_amount);
    }

    // Advance breakdown
    if (order.payment_mode === 'cod') {
      if (advanceRow) {
        advanceRow.classList.remove('hidden');
        if (advanceDisplay) {
          advanceDisplay.textContent = order.advance_paid_amount > 0
            ? formatPriceSafe(order.advance_paid_amount)
            : `Awaiting ${formatPriceSafe(order.cod_advance_required)}`;
        }
      }
      if (codDueRow) {
        codDueRow.classList.remove('hidden');
        if (codDueDisplay) {
          codDueDisplay.textContent = formatPriceSafe(order.cod_due_amount);
        }
      }
    } else {
      if (advanceRow) advanceRow.classList.add('hidden');
      if (codDueRow) codDueRow.classList.add('hidden');
    }

    // Items list
    const itemsList = document.getElementById('orderItemsList');
    if (itemsList && Array.isArray(order.items)) {
      itemsList.innerHTML = order.items
        .map(function (item) {
          const img = typeof window.imageUrl === 'function' ? window.imageUrl(item.image_key) : '';
          const name = typeof window.escapeHtml === 'function' ? window.escapeHtml(item.product_name) : item.product_name;
          const size = typeof window.escapeHtml === 'function' ? window.escapeHtml(item.size) : item.size;
          const lineTotal = formatPriceSafe(item.price * item.quantity);
          const unitPrice = formatPriceSafe(item.price);

          return `
            <div class="flex items-center gap-4 py-3">
              <img src="${img}" alt="${name}" class="w-16 h-20 object-cover rounded-xl bg-blush/30 shrink-0"
                   onerror="this.onerror=null;this.src=(window.PLACEHOLDER_IMAGE||'')">
              <div class="flex-1 min-w-0">
                <p class="font-medium text-sm text-ink truncate">${name}</p>
                <p class="text-xs text-ink/60 mt-0.5">Size: <span class="font-medium text-ink">${size || '—'}</span> &middot; Quantity: ${item.quantity}</p>
                <p class="text-xs text-ink/50 mt-0.5">${unitPrice} each</p>
              </div>
              <div class="text-right">
                <span class="text-sm font-semibold text-ink">${lineTotal}</span>
              </div>
            </div>
          `;
        })
        .join('');
    }

    // Estimated delivery display & shipping info
    const delEstDisplay = document.getElementById('deliveryEstimateDisplay');
    if (delEstDisplay) {
      delEstDisplay.textContent = order.delivery_estimate || (order.shipping_method === 'express' ? '2 to 3 business days' : '5 to 7 business days');
    }

    const shippingMethodEl = document.getElementById('shippingMethodDisplay');
    const shippingFeeEl = document.getElementById('shippingFeeDisplay');
    if (shippingMethodEl) {
      shippingMethodEl.textContent = order.shipping_method === 'express' ? 'Express Delivery (2–3 days)' : 'Standard Delivery (5–7 days)';
    }
    if (shippingFeeEl) {
      shippingFeeEl.textContent = formatPriceSafe(order.shipping_amount || 0);
    }

    // Post-Checkout Media Review Popup Modal (~1.2s delay, once per order session)
    setupReviewPopupModal(order);
  }

  let popupMediaKeys = [];

  function setupReviewPopupModal(order) {
    if (!order || !order.order_ref) return;

    const sessionKey = 'reviewed_' + order.order_ref;
    if (sessionStorage.getItem(sessionKey)) {
      return; // Already reviewed or dismissed this session
    }

    const modal = document.getElementById('reviewPopupModal');
    const closeBtn = document.getElementById('closeReviewModalBtn');
    const laterBtn = document.getElementById('maybeLaterBtn');
    const form = document.getElementById('popupReviewForm');
    const nameInput = document.getElementById('pRev_name');
    const refInput = document.getElementById('pRev_orderRef');
    const starsContainer = document.getElementById('pRev_stars');
    const ratingInput = document.getElementById('pRev_rating');
    const commentInput = document.getElementById('pRev_comment');
    const fileInput = document.getElementById('pRev_mediaFileInput');
    const previewList = document.getElementById('pRev_mediaPreviewList');
    const statusText = document.getElementById('pRev_uploadStatus');
    const alertBox = document.getElementById('reviewModalAlert');
    const submitBtn = document.getElementById('pRev_submitBtn');

    if (!modal || !form) return;

    if (nameInput) nameInput.value = order.customer_name || '';
    if (refInput) refInput.value = order.order_ref;
    popupMediaKeys = [];

    // Media preview rendering
    function renderPopupMediaPreviews() {
      if (!previewList) return;
      if (!popupMediaKeys.length) {
        previewList.innerHTML = '<span class="text-[11px] text-ink/40 p-1">No media attached</span>';
        return;
      }

      previewList.innerHTML = popupMediaKeys.map((item, idx) => {
        return `
          <div class="relative w-14 h-16 rounded-xl overflow-hidden border border-beige bg-blush/30 shrink-0">
            ${
              item.media_type === 'video'
                ? `<div class="w-full h-full bg-ink/90 flex flex-col items-center justify-center text-white text-[9px]"><span class="text-xs">▶</span><span>Video</span></div>`
                : `<img src="${item.url}" alt="Review media ${idx}" class="w-full h-full object-cover">`
            }
            <button type="button" onclick="window.removePopupMedia(${idx})"
                    class="absolute top-0.5 right-0.5 w-4 h-4 bg-red-600 hover:bg-red-700 text-white rounded-full flex items-center justify-center text-[10px] leading-none shadow">&times;</button>
          </div>
        `;
      }).join('');
    }

    renderPopupMediaPreviews();

    window.removePopupMedia = function (idx) {
      popupMediaKeys.splice(idx, 1);
      renderPopupMediaPreviews();
    };

    // Wire star picker
    if (starsContainer && ratingInput) {
      const starNodes = Array.from(starsContainer.querySelectorAll('.modal-star'));
      function updateStarNodes(val) {
        starNodes.forEach((node) => {
          const v = parseInt(node.getAttribute('data-val') || '5', 10);
          if (v <= val) {
            node.className = 'modal-star hover:text-accent transition text-accent';
          } else {
            node.className = 'modal-star hover:text-accent transition text-beige';
          }
        });
      }

      starNodes.forEach((node) => {
        node.addEventListener('click', function () {
          const v = parseInt(this.getAttribute('data-val') || '5', 10);
          ratingInput.value = String(v);
          updateStarNodes(v);
        });
      });
      updateStarNodes(5);
    }

    // File upload
    fileInput?.addEventListener('change', async function (e) {
      const file = e.target.files?.[0];
      if (!file) return;

      if (popupMediaKeys.length >= 3) {
        if (statusText) statusText.textContent = 'Maximum 3 photos/videos allowed per review.';
        return;
      }

      if (statusText) statusText.textContent = 'Uploading media...';

      const formData = new FormData();
      formData.append('file', file);

      try {
        const res = await fetch('/api/reviews/upload', {
          method: 'POST',
          body: formData,
        });
        const data = await res.json().catch(() => null);

        if (res.ok && data?.ok && data.key) {
          popupMediaKeys.push({
            key: data.key,
            url: data.url,
            media_type: data.media_type,
          });
          if (statusText) statusText.textContent = 'Media uploaded successfully!';
          renderPopupMediaPreviews();
        } else {
          if (statusText) statusText.textContent = data?.error || 'Upload failed.';
        }
      } catch {
        if (statusText) statusText.textContent = 'Network error uploading file.';
      } finally {
        fileInput.value = '';
      }
    });

    function dismissModal() {
      modal.classList.add('hidden');
      sessionStorage.setItem(sessionKey, 'dismissed');
    }

    closeBtn?.addEventListener('click', dismissModal);
    laterBtn?.addEventListener('click', dismissModal);

    // Form submit
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      const reviewerName = (nameInput ? nameInput.value : '').trim();
      const rating = parseInt(ratingInput ? ratingInput.value : '5', 10);
      const comment = (commentInput ? commentInput.value : '').trim();

      if (!reviewerName || reviewerName.length < 2) {
        if (alertBox) {
          alertBox.className = 'p-3 rounded-xl text-xs font-medium bg-red-50 text-red-800 border border-red-200';
          alertBox.textContent = 'Please enter your name (at least 2 characters).';
          alertBox.classList.remove('hidden');
        }
        return;
      }

      if (!comment || comment.length < 5) {
        if (alertBox) {
          alertBox.className = 'p-3 rounded-xl text-xs font-medium bg-red-50 text-red-800 border border-red-200';
          alertBox.textContent = 'Please share a review of at least 5 characters.';
          alertBox.classList.remove('hidden');
        }
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Submitting...';
      }

      try {
        const payload = {
          reviewer_name: reviewerName,
          rating,
          comment,
          order_ref: order.order_ref,
          media_keys: popupMediaKeys.map((m) => m.key),
        };

        const res = await fetch('/api/reviews', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => null);

        if (res.ok && data?.ok) {
          sessionStorage.setItem(sessionKey, 'submitted');
          if (alertBox) {
            alertBox.className = 'p-3 rounded-xl text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200';
            alertBox.textContent = 'Thank you! Your verified review has been published.';
            alertBox.classList.remove('hidden');
          }
          setTimeout(() => {
            modal.classList.add('hidden');
          }, 1500);
        } else {
          if (alertBox) {
            alertBox.className = 'p-3 rounded-xl text-xs font-medium bg-red-50 text-red-800 border border-red-200';
            alertBox.textContent = data?.error || 'Failed to submit review.';
            alertBox.classList.remove('hidden');
          }
        }
      } catch {
        if (alertBox) {
          alertBox.className = 'p-3 rounded-xl text-xs font-medium bg-red-50 text-red-800 border border-red-200';
          alertBox.textContent = 'Network error submitting review.';
          alertBox.classList.remove('hidden');
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Submit Review';
        }
      }
    });

    // Auto popup after 1.2s delay
    setTimeout(() => {
      if (!sessionStorage.getItem(sessionKey)) {
        modal.classList.remove('hidden');
      }
    }, 1200);
  }

  function setupConfirmationReview(order) {
    const starPicker = document.getElementById('confirmStarPicker');
    const submitBtn = document.getElementById('submitConfirmReviewBtn');
    const commentEl = document.getElementById('confirmReviewComment');
    const statusEl = document.getElementById('confirmReviewStatus');
    const promptWrap = document.getElementById('reviewPrompt');
    const successWrap = document.getElementById('reviewSuccess');

    if (!starPicker || !submitBtn) return;

    const stars = Array.from(starPicker.querySelectorAll('.conf-star'));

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
        confirmSelectedRating = rating;
        highlightStars(rating);
      });
    });

    highlightStars(confirmSelectedRating);

    submitBtn.addEventListener('click', async function () {
      const comment = (commentEl ? commentEl.value : '').trim();
      if (!comment) {
        if (statusEl) statusEl.textContent = 'Please enter a few words about your experience.';
        return;
      }

      submitBtn.disabled = true;
      if (statusEl) statusEl.textContent = 'Submitting your review...';

      try {
        const res = await fetch('/api/reviews', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reviewer_name: order.customer_name,
            rating: confirmSelectedRating,
            comment: comment,
            order_ref: order.order_ref,
          }),
        });

        const data = await res.json().catch(() => null);

        if (res.ok) {
          if (promptWrap) promptWrap.classList.add('hidden');
          if (successWrap) successWrap.classList.remove('hidden');
        } else {
          submitBtn.disabled = false;
          if (statusEl) statusEl.textContent = data?.error || 'Could not submit review. Please try again.';
        }
      } catch (err) {
        submitBtn.disabled = false;
        if (statusEl) statusEl.textContent = 'Network error submitting review.';
      }
    });
  }

  function startPaymentPolling(orderRef) {
    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }

    const verifyingNotice = document.getElementById('verifyingNotice');
    const verifyingFallback = document.getElementById('verifyingFallback');

    if (verifyingNotice) verifyingNotice.classList.remove('hidden');
    if (verifyingFallback) verifyingFallback.classList.add('hidden');

    let attempts = 0;
    const maxAttempts = 12; // 12 * 2.5s = 30s

    pollInterval = setInterval(async function () {
      attempts++;
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(orderRef)}`, {
          cache: 'no-store',
        });
        if (response.ok) {
          const updated = await response.json();
          if (updated) {
            const isConfirmed =
              updated.status === 'paid' ||
              (updated.payment_mode === 'cod' && updated.status === 'pending');

            if (isConfirmed || updated.status === 'cancelled') {
              clearInterval(pollInterval);
              pollInterval = null;
              if (verifyingNotice) verifyingNotice.classList.add('hidden');
              renderOrder(updated);
              return;
            }
          }
        }
      } catch (err) {
        console.warn('[confirmation] Polling check failed:', err);
      }

      if (attempts >= maxAttempts) {
        clearInterval(pollInterval);
        pollInterval = null;
        if (verifyingNotice) verifyingNotice.classList.add('hidden');
        if (verifyingFallback) verifyingFallback.classList.remove('hidden');
      }
    }, 2500);
  }

  async function loadOrder() {
    const orderRef = getQueryParam('ref');
    const paymentState = getQueryParam('payment');

    const loadingState = document.getElementById('loadingState');
    const errorState = document.getElementById('errorState');
    const errorMessage = document.getElementById('errorMessage');

    if (!orderRef) {
      if (loadingState) loadingState.classList.add('hidden');
      if (errorState) errorState.classList.remove('hidden');
      if (errorMessage) errorMessage.textContent = 'No order reference was provided in the URL.';
      return;
    }

    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderRef)}`, {
        cache: 'no-store',
      });

      if (!response.ok) {
        if (loadingState) loadingState.classList.add('hidden');
        if (errorState) errorState.classList.remove('hidden');
        if (errorMessage) {
          errorMessage.textContent = response.status === 404
            ? `Order "${orderRef}" could not be found. Please check your reference.`
            : `Failed to load order (${response.status}).`;
        }
        return;
      }

      const order = await response.json();
      renderOrder(order);

      // If awaiting payment (or redirected with ?payment=verifying) and not yet confirmed, poll for status flip
      const isConfirmed =
        order.status === 'paid' ||
        (order.payment_mode === 'cod' && order.status === 'pending');

      if (order.status === 'awaiting_payment' || (paymentState === 'verifying' && !isConfirmed)) {
        startPaymentPolling(orderRef);
      }
    } catch (err) {
      console.error('[confirmation] Load failed:', err);
      if (loadingState) loadingState.classList.add('hidden');
      if (errorState) errorState.classList.remove('hidden');
      if (errorMessage) errorMessage.textContent = 'Network error while loading order details.';
    }
  }

  function initConfirmation() {
    loadOrder();

    const copyBtn = document.getElementById('copySummaryBtn');
    const copyText = document.getElementById('copyBtnText');

    if (copyBtn) {
      copyBtn.addEventListener('click', async function () {
        if (!currentOrder) return;
        const summary = buildSummaryText(currentOrder);

        try {
          await navigator.clipboard.writeText(summary);
          if (copyText) {
            const original = copyText.textContent;
            copyText.textContent = '✓ Copied!';
            setTimeout(function () {
              copyText.textContent = original;
            }, 2000);
          }
        } catch {
          // Fallback
          const ta = document.createElement('textarea');
          ta.value = summary;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          if (copyText) {
            const original = copyText.textContent;
            copyText.textContent = '✓ Copied!';
            setTimeout(function () {
              copyText.textContent = original;
            }, 2000);
          }
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initConfirmation);
  } else {
    initConfirmation();
  }
})(window, document);
