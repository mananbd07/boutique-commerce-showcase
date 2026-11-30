(function (window, document) {
  'use strict';

  let currentTab = 'dashboard';
  let cachedCategories = [];
  let cachedProducts = [];

  // ---------------------------------------------------------------------------
  // Helper / Utility Functions
  // ---------------------------------------------------------------------------

  function formatPriceInr(paise) {
    if (typeof window.formatPrice === 'function') {
      return window.formatPrice(paise);
    }
    return `₹${Math.round((Number(paise) || 0) / 100)}`;
  }

  function resolveImageUrl(key) {
    if (typeof window.imageUrl === 'function') {
      return window.imageUrl(key);
    }
    return key || '';
  }

  function escapeHtml(val) {
    if (typeof window.escapeHtml === 'function') {
      return window.escapeHtml(val);
    }
    return String(val ?? '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    const isError = type === 'error';
    toast.className = `pointer-events-auto px-4 py-2.5 rounded-2xl text-xs font-medium shadow-lg transition-all duration-300 transform translate-y-2 opacity-0 flex items-center gap-2 ${
      isError
        ? 'bg-red-900 text-white border border-red-700'
        : 'bg-ink text-white border border-beige/40'
    }`;
    toast.innerHTML = `
      <span>${isError ? '⚠️' : '✓'}</span>
      <span>${escapeHtml(message)}</span>
    `;

    container.appendChild(toast);
    requestAnimationFrame(() => {
      toast.classList.remove('translate-y-2', 'opacity-0');
    });

    setTimeout(() => {
      toast.classList.add('opacity-0', 'translate-y-2');
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }

  // ---------------------------------------------------------------------------
  // Tab Switching
  // ---------------------------------------------------------------------------

  function switchTab(tabName) {
    currentTab = tabName;

    // Update tab button classes
    const tabs = document.querySelectorAll('.nav-tab');
    tabs.forEach(function (btn) {
      if (btn.getAttribute('data-tab') === tabName) {
        btn.className = 'nav-tab px-4 py-2 rounded-full transition bg-accent text-white shadow-sm';
      } else {
        btn.className = 'nav-tab px-4 py-2 rounded-full transition text-ink/70 hover:bg-blush/40 hover:text-ink';
      }
    });

    // Toggle views
    const views = document.querySelectorAll('.tab-view');
    views.forEach(function (v) {
      v.classList.add('hidden');
    });

    const activeView = document.getElementById(`tabView_${tabName}`);
    if (activeView) activeView.classList.remove('hidden');

    // Load data for active tab
    if (tabName === 'dashboard') loadDashboard();
    else if (tabName === 'products') loadProducts();
    else if (tabName === 'orders') loadOrders();
    else if (tabName === 'reviews') loadAdminReviews();
    else if (tabName === 'categories') loadCategories();
    else if (tabName === 'storefront') loadStorefrontSettings();
  }
  window.adminSwitchTab = switchTab;

  // ---------------------------------------------------------------------------
  // Authentication & Session
  // ---------------------------------------------------------------------------

  async function checkAuth() {
    try {
      const res = await fetch('/api/admin/me', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated) {
          showAdminShell();
          return;
        }
      }
    } catch (err) {
      console.warn('[admin] Auth check error:', err);
    }
    showLoginScreen();
  }

  function showLoginScreen() {
    document.getElementById('loginScreen').classList.remove('hidden');
    document.getElementById('adminShell').classList.add('hidden');
  }

  function showAdminShell() {
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('adminShell').classList.remove('hidden');
    switchTab(currentTab);
  }

  async function handleLogin(e) {
    e.preventDefault();
    const passwordInput = document.getElementById('adminPassword');
    const submitBtn = document.getElementById('loginSubmitBtn');
    const spinner = document.getElementById('loginSpinner');
    const errBox = document.getElementById('loginError');

    const password = passwordInput.value;
    if (!password) return;

    errBox.classList.add('hidden');
    submitBtn.disabled = true;
    spinner.classList.remove('hidden');

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });

      const data = await res.json().catch(() => null);

      if (res.ok) {
        passwordInput.value = '';
        showAdminShell();
        showToast('Signed in successfully');
      } else {
        errBox.textContent = data?.error || 'Invalid admin credentials.';
        errBox.classList.remove('hidden');
      }
    } catch (err) {
      errBox.textContent = 'Network error while attempting to sign in.';
      errBox.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      spinner.classList.add('hidden');
    }
  }

  async function handleLogout() {
    try {
      await fetch('/api/admin/logout', { method: 'POST' });
    } catch {}
    showToast('Logged out');
    showLoginScreen();
  }

  // ---------------------------------------------------------------------------
  // Dashboard Tab Logic
  // ---------------------------------------------------------------------------

  async function loadDashboard() {
    try {
      const res = await fetch('/api/admin/dashboard', { cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 401) showLoginScreen();
        return;
      }
      const data = await res.json();

      // Today metrics
      document.getElementById('dash_todayOrders').textContent = data.today.order_count;
      document.getElementById('dash_todayRevenue').textContent = formatPriceInr(data.today.revenue_paise);
      document.getElementById('dash_todayPending').textContent = data.today.pending_count;
      document.getElementById('dash_todayPaid').textContent = data.today.paid_count;

      // Status Pipeline
      const pipeline = document.getElementById('dash_statusPipeline');
      if (pipeline) {
        const statuses = [
          { key: 'pending', label: 'Pending COD', bg: 'bg-amber-100 text-amber-900' },
          { key: 'paid', label: 'Paid Online', bg: 'bg-emerald-100 text-emerald-900' },
          { key: 'shipped', label: 'Shipped', bg: 'bg-blue-100 text-blue-900' },
          { key: 'delivered', label: 'Delivered', bg: 'bg-emerald-100 text-emerald-900' },
          { key: 'awaiting_payment', label: 'Awaiting Online Payment', bg: 'bg-yellow-100 text-yellow-900' },
          { key: 'cancelled', label: 'Cancelled', bg: 'bg-rose-100 text-rose-900' },
        ];

        pipeline.innerHTML = statuses
          .map(function (s) {
            const count = data.status_counts[s.key] || 0;
            return `
              <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full ${s.bg} font-medium">
                <span>${s.label}:</span>
                <span class="font-bold">${count}</span>
              </span>
            `;
          })
          .join('');
      }

      // Low Stock items
      const lowStockList = document.getElementById('dash_lowStockList');
      if (lowStockList) {
        if (!data.low_stock || data.low_stock.length === 0) {
          lowStockList.innerHTML = '<p class="text-xs text-ink/50 py-4 text-center">No low-stock items. Inventory looks healthy!</p>';
        } else {
          lowStockList.innerHTML = data.low_stock
            .map(function (item) {
              const img = resolveImageUrl(item.image_key);
              return `
                <div class="flex items-center justify-between p-2.5 rounded-2xl bg-cream/50 border border-beige/60">
                  <div class="flex items-center gap-3">
                    <img src="${img}" alt="" class="w-10 h-12 object-cover rounded-lg bg-blush/30"
                         onerror="this.onerror=null;this.src=(window.PLACEHOLDER_IMAGE||'')">
                    <div>
                      <p class="text-xs font-medium text-ink">${escapeHtml(item.product_name)}</p>
                      <p class="text-[11px] text-ink/60">Size: <span class="font-bold">${escapeHtml(item.size)}</span> &middot; Stock: <span class="text-accent font-bold">${item.stock}</span></p>
                    </div>
                  </div>
                  <button type="button" onclick="window.adminQuickRestock(${item.product_id}, '${escapeHtml(item.size)}', ${item.stock})"
                          class="bg-white border border-beige hover:border-accent hover:text-accent px-2.5 py-1 rounded-lg text-xs font-semibold shadow-sm transition">
                    + Restock
                  </button>
                </div>
              `;
            })
            .join('');
        }
      }

      // Recent Orders
      const recentList = document.getElementById('dash_recentOrdersList');
      if (recentList) {
        if (!data.recent_orders || data.recent_orders.length === 0) {
          recentList.innerHTML = '<p class="text-xs text-ink/50 py-4 text-center">No orders placed yet.</p>';
        } else {
          recentList.innerHTML = data.recent_orders
            .map(function (order) {
              return `
                <div class="flex items-center justify-between p-2.5 rounded-2xl bg-cream/50 border border-beige/60 text-xs">
                  <div>
                    <div class="flex items-center gap-2">
                      <span class="font-mono font-medium text-ink">${order.order_ref}</span>
                      <span class="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full ${order.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}">${order.status}</span>
                    </div>
                    <p class="text-[11px] text-ink/60 mt-0.5">${escapeHtml(order.customer_name)} &middot; ${formatPriceInr(order.total_amount)}</p>
                  </div>
                  <button type="button" onclick="window.adminSwitchTab('orders')" class="text-accent hover:underline font-medium text-[11px]">
                    Details &rarr;
                  </button>
                </div>
              `;
            })
            .join('');
        }
      }

      // Integrations status card
      await loadIntegrationsStatus();
    } catch (err) {
      console.error('[dashboard] Failed to load metrics:', err);
    }
  }

  async function loadIntegrationsStatus() {
    const webhookInput = document.getElementById('integ_webhook_url');
    if (webhookInput) {
      webhookInput.value = `${window.location.origin}/api/webhooks/razorpay`;
    }

    const rzpBadge = document.getElementById('integ_razorpay_badge');
    const rzpDesc = document.getElementById('integ_razorpay_desc');
    const waBadge = document.getElementById('integ_whatsapp_badge');
    const waDesc = document.getElementById('integ_whatsapp_desc');
    const secBadge = document.getElementById('integ_security_badge');
    const secDesc = document.getElementById('integ_security_desc');

    try {
      const res = await fetch('/api/admin/integrations', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();

      // Razorpay status
      if (rzpBadge && rzpDesc && data.razorpay) {
        if (data.razorpay.ready) {
          if (data.razorpay.mode === 'live') {
            rzpBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800';
            rzpBadge.textContent = 'Active (Live)';
            rzpDesc.textContent = 'Accepting live UPI, cards, netbanking & ₹200 COD advance.';
          } else {
            rzpBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800';
            rzpBadge.textContent = 'Active (Test Mode)';
            rzpDesc.textContent = 'Configured with test keys. Ready for simulation.';
          }
        } else {
          rzpBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900';
          rzpBadge.textContent = 'Not Configured';
          rzpDesc.textContent = 'Set RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET in Wrangler.';
        }
      }

      // WhatsApp status
      if (waBadge && waDesc && data.whatsapp_alerts) {
        if (data.whatsapp_alerts.ready) {
          waBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800';
          if (data.whatsapp_alerts.provider === 'callmebot') {
            waBadge.textContent = 'Active (CallMeBot)';
            waDesc.textContent = 'Sending free instant order alerts to store owner.';
          } else {
            waBadge.textContent = 'Active (Meta Cloud)';
            waDesc.textContent = 'Sending real-time order alerts via WhatsApp Cloud API.';
          }
        } else {
          waBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900';
          waBadge.textContent = 'Not Configured';
          waDesc.textContent = 'Set CALLMEBOT_API_KEY in Wrangler to enable alerts.';
        }
      }

      // Admin security status
      if (secBadge && secDesc && data.admin_auth) {
        if (data.admin_auth.password_configured) {
          secBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800';
          secBadge.textContent = 'Configured';
          secDesc.textContent = 'Protected by PBKDF2-SHA256 password hash.';
        } else {
          secBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900';
          secBadge.textContent = 'Unconfigured';
          secDesc.textContent = 'Set ADMIN_PASSWORD_HASH in Wrangler.';
        }
      }
    } catch (e) {
      console.warn('[integrations] Status fetch error:', e);
    }
  }

  window.adminQuickRestock = async function (productId, size, currentStock) {
    const input = prompt(`Restock ${size} for Product #${productId}.\nEnter new total stock count:`, currentStock + 5);
    if (input === null) return;
    const newStock = parseInt(input, 10);
    if (!Number.isInteger(newStock) || newStock < 0) {
      alert('Please enter a valid non-negative integer.');
      return;
    }

    try {
      const res = await fetch(`/api/admin/products/${productId}/stock`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ size, stock: newStock }),
      });
      if (res.ok) {
        showToast(`Updated stock to ${newStock}`);
        loadDashboard();
      } else {
        const err = await res.json().catch(() => null);
        showToast(err?.error || 'Failed to update stock', 'error');
      }
    } catch {
      showToast('Network error updating stock', 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // Products & Per-Size Stock Tab Logic
  // ---------------------------------------------------------------------------

  async function loadProducts() {
    try {
      const [prodRes, catRes] = await Promise.all([
        fetch('/api/admin/products', { cache: 'no-store' }),
        fetch('/api/admin/categories', { cache: 'no-store' }),
      ]);

      if (prodRes.status === 401 || catRes.status === 401) {
        showLoginScreen();
        return;
      }

      cachedProducts = (await prodRes.json()) || [];
      cachedCategories = (await catRes.json()) || [];

      // Populate category filter dropdown
      const filterSelect = document.getElementById('prodCategoryFilter');
      if (filterSelect) {
        const currentVal = filterSelect.value;
        filterSelect.innerHTML = '<option value="all">All Categories</option>' +
          cachedCategories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
        filterSelect.value = currentVal || 'all';
      }

      renderProductsList();
    } catch (err) {
      console.error('[products] Load error:', err);
    }
  }

  function renderProductsList() {
    const container = document.getElementById('productsList');
    if (!container) return;

    const searchTerm = (document.getElementById('prodSearchInput')?.value || '').toLowerCase().trim();
    const categoryFilter = document.getElementById('prodCategoryFilter')?.value || 'all';

    const filtered = cachedProducts.filter(function (p) {
      const codeStr = (p.product_code || '').toLowerCase();
      const matchesSearch = !searchTerm || p.name.toLowerCase().includes(searchTerm) || p.slug.toLowerCase().includes(searchTerm) || codeStr.includes(searchTerm);
      const matchesCategory = categoryFilter === 'all' || String(p.category_id) === String(categoryFilter);
      return matchesSearch && matchesCategory;
    });

    if (filtered.length === 0) {
      container.innerHTML = '<div class="bg-white/70 p-8 rounded-3xl border border-beige text-center text-xs text-ink/60">No products match your filter criteria.</div>';
      return;
    }

    container.innerHTML = filtered
      .map(function (p) {
        const img = resolveImageUrl(p.image_key);
        const inrPrice = Math.round(p.price / 100);
        const stockBadgeClass = p.total_stock === 0
          ? 'bg-red-100 text-red-800 border-red-200'
          : p.total_stock <= 3
            ? 'bg-amber-100 text-amber-900 border-amber-200'
            : 'bg-emerald-100 text-emerald-800 border-emerald-200';

        // Per size rows
        const sizesHtml = (p.sizes || [])
          .map(function (s) {
            return `
              <div class="inline-flex items-center gap-1.5 bg-cream/70 border border-beige rounded-xl px-2.5 py-1 text-xs">
                <span class="font-semibold text-ink">${escapeHtml(s.size)}</span>
                <button type="button" onclick="window.adminChangeStock(${p.id}, '${escapeHtml(s.size)}', -1)"
                        class="w-5 h-5 rounded bg-white border border-beige hover:bg-blush/40 flex items-center justify-center font-bold text-ink leading-none">
                  −
                </button>
                <input type="number" min="0" value="${s.stock}"
                       onchange="window.adminSetStock(${p.id}, '${escapeHtml(s.size)}', this.value)"
                       class="w-10 bg-white border border-beige rounded text-center text-xs py-0.5" />
                <button type="button" onclick="window.adminChangeStock(${p.id}, '${escapeHtml(s.size)}', 1)"
                        class="w-5 h-5 rounded bg-white border border-beige hover:bg-blush/40 flex items-center justify-center font-bold text-ink leading-none">
                  +
                </button>
                <button type="button" onclick="window.adminRemoveSize(${p.id}, '${escapeHtml(s.size)}')"
                        title="Remove size" class="text-ink/40 hover:text-red-600 ml-1 text-sm leading-none">&times;</button>
              </div>
            `;
          })
          .join('');

        return `
          <div class="bg-white/80 p-5 rounded-3xl border border-beige shadow-sm space-y-4">
            <div class="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
              <div class="flex items-center gap-4">
                <img src="${img}" alt="${escapeHtml(p.name)}" class="w-16 h-20 object-cover rounded-2xl bg-blush/30 shrink-0 border border-beige/60"
                     onerror="this.onerror=null;this.src=(window.PLACEHOLDER_IMAGE||'')">
                <div>
                  <div class="flex items-center gap-2">
                    <h3 class="font-serif text-lg font-semibold text-ink">${escapeHtml(p.name)}</h3>
                    <span class="text-[11px] font-mono bg-cream px-2 py-0.5 rounded-full border border-beige font-semibold text-ink/80">
                      ${escapeHtml(p.product_code || 'PTP-XXX')}
                    </span>
                    <span class="text-[11px] px-2 py-0.5 rounded-full font-medium border ${stockBadgeClass}">
                      ${p.total_stock} in stock
                    </span>
                  </div>
                  <p class="text-xs text-ink/60 mt-0.5">
                    Category: <span class="font-medium text-ink">${escapeHtml(p.category_name || 'Uncategorized')}</span> &middot; Price: <span class="font-semibold text-accent font-serif">₹${inrPrice}</span>
                  </p>
                  <p class="text-[11px] text-ink/50 mt-0.5">Slug: <code class="bg-cream px-1.5 py-0.5 rounded">${escapeHtml(p.slug)}</code></p>
                </div>
              </div>

              <div class="flex items-center gap-2 self-start sm:self-auto">
                <button type="button" onclick="window.adminEditProduct(${p.id})"
                        class="bg-cream border border-beige hover:border-accent hover:text-accent px-3 py-1.5 rounded-xl text-xs font-medium transition">
                  Edit Details
                </button>
                <button type="button" onclick="window.adminDeleteProduct(${p.id}, '${escapeHtml(p.name)}')"
                        class="bg-cream border border-beige hover:border-red-400 hover:text-red-700 px-3 py-1.5 rounded-xl text-xs font-medium transition">
                  Delete
                </button>
              </div>
            </div>

            <!-- Inline Per-Size Stock Manager -->
            <div class="pt-3 border-t border-beige/50">
              <div class="flex items-center justify-between mb-2">
                <span class="text-[11px] uppercase tracking-wider font-semibold text-ink/60">Per-Size Stock Controls:</span>
                <button type="button" onclick="window.adminAddSizePrompt(${p.id})"
                        class="text-xs text-accent hover:underline font-medium">
                  + Add Size
                </button>
              </div>
              <div class="flex flex-wrap gap-2">
                ${sizesHtml || '<span class="text-xs text-ink/50">No sizes configured yet.</span>'}
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // Stock mutators
  window.adminSetStock = async function (productId, size, value) {
    const stock = parseInt(value, 10);
    if (!Number.isInteger(stock) || stock < 0) {
      showToast('Stock must be a non-negative integer', 'error');
      loadProducts();
      return;
    }

    try {
      const res = await fetch(`/api/admin/products/${productId}/stock`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ size, stock }),
      });
      if (res.ok) {
        showToast(`Saved stock for size ${size} (${stock})`);
        loadProducts();
      } else {
        const err = await res.json().catch(() => null);
        showToast(err?.error || 'Failed to update stock', 'error');
      }
    } catch {
      showToast('Network error updating stock', 'error');
    }
  };

  window.adminChangeStock = function (productId, size, delta) {
    const product = cachedProducts.find(p => p.id === productId);
    if (!product) return;
    const sizeObj = (product.sizes || []).find(s => s.size === size);
    const currentStock = sizeObj ? sizeObj.stock : 0;
    const nextStock = Math.max(0, currentStock + delta);
    window.adminSetStock(productId, size, nextStock);
  };

  window.adminRemoveSize = async function (productId, size) {
    if (!confirm(`Are you sure you want to remove size "${size}" from this product?`)) return;

    try {
      const res = await fetch(`/api/admin/products/${productId}/sizes`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sizes: [{ size, stock: 0, remove: true }] }),
      });
      if (res.ok) {
        showToast(`Size "${size}" removed`);
        loadProducts();
      } else {
        showToast('Failed to remove size', 'error');
      }
    } catch {
      showToast('Network error removing size', 'error');
    }
  };

  window.adminAddSizePrompt = function (productId) {
    const sizeName = prompt('Enter size label (e.g. XS, S, M, L, XL, 28, 30):');
    if (!sizeName || !sizeName.trim()) return;
    const stockInput = prompt(`Enter initial stock for size "${sizeName.trim()}":`, '5');
    if (stockInput === null) return;
    const stock = Math.max(0, parseInt(stockInput, 10) || 0);

    window.adminSetStock(productId, sizeName.trim(), stock);
  };

  window.adminDeleteProduct = async function (productId, productName) {
    if (!confirm(`Are you sure you want to delete "${productName}"? This cannot be undone.`)) return;

    try {
      const res = await fetch(`/api/admin/products/${productId}`, { method: 'DELETE' });
      const data = await res.json().catch(() => null);

      if (res.ok) {
        showToast(`Deleted "${productName}"`);
        loadProducts();
      } else {
        alert(data?.error || 'Cannot delete product.');
      }
    } catch {
      showToast('Network error deleting product', 'error');
    }
  };

  let modalProductGallery = [];
  let modalCategoryGallery = [];
  let createCategoryGallery = [];

  function isVideoKey(key) {
    return /\.(mp4|webm)$/i.test(key || '');
  }

  function renderProductGalleryThumbnails() {
    const container = document.getElementById('pForm_galleryThumbnails');
    const input = document.getElementById('pForm_galleryKeys');
    if (input) input.value = JSON.stringify(modalProductGallery);
    if (!container) return;

    if (!modalProductGallery.length) {
      container.innerHTML = '<span class="text-[11px] text-ink/40 p-2">No gallery images or videos added yet.</span>';
      return;
    }

    container.innerHTML = modalProductGallery.map(function (key, idx) {
      const isVid = isVideoKey(key);
      const src = resolveImageUrl(key);
      return `
        <div class="relative group w-14 h-16 rounded-xl overflow-hidden border border-beige bg-blush/20 shrink-0">
          ${isVid ? `
            <div class="w-full h-full bg-ink/90 flex flex-col items-center justify-center text-white text-[9px] p-1 text-center">
              <span class="text-xs">▶</span>
              <span class="truncate w-full mt-0.5">Video</span>
            </div>
          ` : `
            <img src="${src}" alt="Gallery ${idx}" class="w-full h-full object-cover" onerror="this.onerror=null;this.src=(window.PLACEHOLDER_IMAGE||'')" />
          `}
          <button type="button" onclick="window.adminRemoveProductGalleryItem(${idx})"
                  class="absolute top-0.5 right-0.5 w-4 h-4 bg-red-600 hover:bg-red-700 text-white rounded-full flex items-center justify-center text-[10px] leading-none shadow transition"
                  title="Remove from gallery">&times;</button>
        </div>
      `;
    }).join('');
  }

  window.adminRemoveProductGalleryItem = function (idx) {
    modalProductGallery.splice(idx, 1);
    renderProductGalleryThumbnails();
  };

  // Product Modal (Add / Edit)
  function openProductModal(product = null) {
    const modal = document.getElementById('productModal');
    const title = document.getElementById('productModalTitle');
    const idField = document.getElementById('pForm_id');
    const nameField = document.getElementById('pForm_name');
    const catField = document.getElementById('pForm_categoryId');
    const priceField = document.getElementById('pForm_priceInr');
    const descField = document.getElementById('pForm_description');
    const imgKeyField = document.getElementById('pForm_imageKey');
    const galleryField = document.getElementById('pForm_galleryKeys');
    const coverPreview = document.getElementById('pForm_coverPreview');
    const newSizesContainer = document.getElementById('pForm_newSizesContainer');

    // Populate category dropdown
    catField.innerHTML = cachedCategories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');

    if (product) {
      title.textContent = 'Edit Product';
      idField.value = product.id;
      nameField.value = product.name;
      catField.value = product.category_id;
      priceField.value = Math.round(product.price / 100);
      descField.value = product.description || '';
      imgKeyField.value = product.image_key || '';
      modalProductGallery = Array.isArray(product.gallery_keys) ? [...product.gallery_keys] : [];
      galleryField.value = JSON.stringify(modalProductGallery);
      coverPreview.src = resolveImageUrl(product.image_key);
      newSizesContainer.classList.add('hidden'); // sizes managed inline
    } else {
      title.textContent = 'Add Product';
      idField.value = '';
      nameField.value = '';
      if (cachedCategories.length > 0) catField.value = cachedCategories[0].id;
      priceField.value = '';
      descField.value = '';
      imgKeyField.value = '';
      modalProductGallery = [];
      galleryField.value = '[]';
      coverPreview.src = resolveImageUrl('');
      newSizesContainer.classList.remove('hidden');
      document.querySelectorAll('#pForm_newSizesList input[data-size]').forEach(inp => {
        inp.value = '1';
      });
    }

    renderProductGalleryThumbnails();
    modal.classList.remove('hidden');
    modal.scrollTop = 0;
    const bodyEl = document.getElementById('productModalBody');
    if (bodyEl) bodyEl.scrollTop = 0;
  }

  window.adminEditProduct = function (productId) {
    const p = cachedProducts.find(item => item.id === productId);
    if (p) openProductModal(p);
  };

  async function handleProductFormSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('pForm_id').value;
    const name = document.getElementById('pForm_name').value.trim();
    const category_id = Number(document.getElementById('pForm_categoryId').value);
    const priceInr = Number(document.getElementById('pForm_priceInr').value);
    const description = document.getElementById('pForm_description').value.trim();
    const image_key = document.getElementById('pForm_imageKey').value.trim();
    const galleryKeysRaw = document.getElementById('pForm_galleryKeys').value.trim();

    if (!name || !priceInr || priceInr <= 0) {
      alert('Please provide a valid product name and price in INR.');
      return;
    }

    const price_paise = Math.round(priceInr * 100);

    let gallery_keys = [];
    try {
      if (galleryKeysRaw) gallery_keys = JSON.parse(galleryKeysRaw);
    } catch {
      gallery_keys = galleryKeysRaw.split(',').map(s => s.trim()).filter(Boolean);
    }

    const saveBtn = document.getElementById('saveProductBtn');
    saveBtn.disabled = true;

    try {
      if (id) {
        // Update product (keep existing slug and product_code intact on backend)
        const res = await fetch(`/api/admin/products/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category_id,
            name,
            description,
            price_paise,
            image_key,
            gallery_keys,
          }),
        });
        if (res.ok) {
          showToast('Product updated successfully');
          document.getElementById('productModal').classList.add('hidden');
          loadProducts();
        } else {
          const err = await res.json().catch(() => null);
          alert(err?.error || 'Failed to update product');
        }
      } else {
        // Create product with initial sizes (default stock 1)
        const sizeInputs = document.querySelectorAll('#pForm_newSizesList input[data-size]');
        const sizes = Array.from(sizeInputs).map(function (inp) {
          return {
            size: inp.getAttribute('data-size'),
            stock: Math.max(0, parseInt(inp.value, 10) || 1),
          };
        });

        const res = await fetch('/api/admin/products', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category_id,
            name,
            description,
            price_paise,
            image_key,
            gallery_keys,
            sizes,
          }),
        });

        if (res.ok) {
          showToast('Product created successfully');
          document.getElementById('productModal').classList.add('hidden');
          loadProducts();
        } else {
          const err = await res.json().catch(() => null);
          alert(err?.error || 'Failed to create product');
        }
      }
    } catch {
      alert('Network error saving product.');
    } finally {
      saveBtn.disabled = false;
    }
  }

  // Handle R2 Image Upload in Product Modal
  async function handleImageUpload(file, statusEl, onDone) {
    if (!file) return;
    statusEl.textContent = 'Uploading to R2...';

    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await fetch('/api/admin/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json().catch(() => null);

      if (res.ok && data?.key) {
        statusEl.textContent = 'Uploaded successfully!';
        onDone(data.key);
      } else {
        statusEl.textContent = data?.error || 'Upload failed.';
      }
    } catch {
      statusEl.textContent = 'Network error during upload.';
    }
  }

  // ---------------------------------------------------------------------------
  // Orders Tab Logic
  // ---------------------------------------------------------------------------

  let currentOrderStatusFilter = 'all';

  async function loadOrders() {
    const container = document.getElementById('ordersList');
    if (!container) return;

    container.innerHTML = '<p class="text-xs text-ink/50 py-8 text-center">Loading orders...</p>';

    const query = (document.getElementById('orderSearchInput')?.value || '').trim();
    const params = new URLSearchParams();
    if (currentOrderStatusFilter !== 'all') params.set('status', currentOrderStatusFilter);
    if (query) params.set('q', query);

    try {
      const res = await fetch(`/api/admin/orders?${params.toString()}`, { cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 401) showLoginScreen();
        return;
      }
      const orders = await res.json();

      if (!orders || orders.length === 0) {
        container.innerHTML = '<div class="bg-white/70 p-8 rounded-3xl border border-beige text-center text-xs text-ink/60">No orders found.</div>';
        return;
      }

      container.innerHTML = orders
        .map(function (order) {
          const formattedDate = order.created_at ? new Date(order.created_at).toLocaleString('en-IN') : 'Recent';
          const itemsHtml = (order.items || [])
            .map(function (item) {
              const img = resolveImageUrl(item.image_key);
              return `
                <div class="flex items-center gap-3 py-1.5 border-b border-beige/30 last:border-b-0 text-xs">
                  <img src="${img}" alt="" class="w-10 h-12 object-cover rounded-lg bg-blush/30"
                       onerror="this.onerror=null;this.src=(window.PLACEHOLDER_IMAGE||'')">
                  <div class="flex-1">
                    <p class="font-medium text-ink">${escapeHtml(item.product_name)}</p>
                    <p class="text-ink/60 text-[11px]">Size: <span class="font-bold">${escapeHtml(item.size)}</span> &middot; Qty: ${item.quantity} &middot; ${formatPriceInr(item.price)} each</p>
                  </div>
                  <p class="font-semibold text-ink">${formatPriceInr(item.price * item.quantity)}</p>
                </div>
              `;
            })
            .join('');

          return `
            <div class="bg-white/80 p-5 md:p-6 rounded-3xl border border-beige shadow-sm space-y-4">
              <div class="flex flex-col sm:flex-row justify-between sm:items-center gap-3 border-b border-beige/60 pb-3">
                <div>
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-mono text-sm font-bold text-ink">${order.order_ref}</span>
                    ${
                      order.payment_mode === 'online'
                        ? '<span class="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Online (Razorpay)</span>'
                        : order.advance_paid_amount > 0
                          ? `<span class="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">COD • ₹${Math.round(order.advance_paid_amount / 100)} Paid / ₹${Math.round(order.cod_due_amount / 100)} Due</span>`
                          : order.status === 'awaiting_payment'
                            ? `<span class="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">Awaiting ₹${Math.round((order.cod_advance_required || 20000) / 100)} Advance</span>`
                            : '<span class="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">Cash on Delivery</span>'
                    }
                    ${
                      order.shipping_method === 'express'
                        ? '<span class="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/30">Express (₹250/item)</span>'
                        : '<span class="text-[10px] uppercase font-medium px-2 py-0.5 rounded-full bg-cream border border-beige text-ink/75">Standard (₹80/item)</span>'
                    }
                  </div>
                  <p class="text-[11px] text-ink/50 mt-0.5">Placed: ${formattedDate}</p>
                </div>

                <div class="flex items-center gap-2">
                  <label class="text-xs text-ink/60 font-medium">Status:</label>
                  <select onchange="window.adminUpdateOrderStatus(${order.id}, this.value, '${order.status}')"
                          class="bg-cream border border-beige text-xs font-semibold rounded-xl px-3 py-1.5 focus:outline-none focus:border-accent">
                    <option value="pending" ${order.status === 'pending' ? 'selected' : ''}>Pending</option>
                    <option value="paid" ${order.status === 'paid' ? 'selected' : ''}>Paid</option>
                    <option value="shipped" ${order.status === 'shipped' ? 'selected' : ''}>Shipped</option>
                    <option value="delivered" ${order.status === 'delivered' ? 'selected' : ''}>Delivered</option>
                    <option value="awaiting_payment" ${order.status === 'awaiting_payment' ? 'selected' : ''}>Awaiting Payment</option>
                    <option value="cancelled" ${order.status === 'cancelled' ? 'selected' : ''}>Cancelled</option>
                  </select>
                </div>
              </div>

              <!-- Customer & Details -->
              <div class="grid md:grid-cols-2 gap-4 text-xs">
                <div class="bg-cream/40 p-3.5 rounded-2xl border border-beige/60 space-y-1">
                  <p class="font-medium text-ink">${escapeHtml(order.customer_name)}</p>
                  <p class="text-ink/70">Phone: <a href="tel:${escapeHtml(order.phone)}" class="text-accent underline font-semibold">${escapeHtml(order.phone)}</a></p>
                  ${order.email ? `<p class="text-ink/70">Email: ${escapeHtml(order.email)}</p>` : ''}
                  <p class="text-ink/70 whitespace-pre-line mt-1">${escapeHtml(order.address)}, ${escapeHtml(order.city)} - ${escapeHtml(order.pincode)}</p>
                </div>

                <div class="bg-cream/40 p-3.5 rounded-2xl border border-beige/60 flex flex-col justify-between">
                  <div class="space-y-1">
                    <p class="font-semibold text-ink">Items Ordered:</p>
                    <div class="space-y-1 max-h-32 overflow-y-auto pr-1">
                      ${itemsHtml}
                    </div>
                  </div>
                  <div class="pt-2 border-t border-beige/60 space-y-1 mt-2">
                    <div class="flex justify-between items-center text-[11px] text-ink/65">
                      <span>Shipping (${order.shipping_method === 'express' ? 'Express' : 'Standard'}):</span>
                      <span class="font-medium text-ink">${formatPriceInr(order.shipping_amount || 0)}</span>
                    </div>
                    <div class="flex justify-between items-baseline pt-1 border-t border-beige/40">
                      <span class="font-medium text-ink">Total:</span>
                      <span class="font-serif text-lg font-bold text-accent">${formatPriceInr(order.total_amount)}</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Delivery Estimate & Tracking Note -->
              <div class="bg-cream/30 p-3.5 rounded-2xl border border-beige/60 text-xs space-y-2">
                <div class="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
                  <div class="w-full sm:w-1/3">
                    <label class="block text-[11px] font-medium text-ink/70 mb-1">Delivery Estimate</label>
                    <input type="text" id="order_est_${order.id}" value="${escapeHtml(order.delivery_estimate || '7 to 15 days')}"
                           class="w-full bg-white border border-beige rounded-xl px-3 py-1.5 text-xs text-ink focus:outline-none focus:border-accent">
                  </div>
                  <div class="w-full sm:w-1/2">
                    <label class="block text-[11px] font-medium text-ink/70 mb-1">Tracking Note / AWB / Courier</label>
                    <input type="text" id="order_note_${order.id}" value="${escapeHtml(order.tracking_note || '')}" placeholder="e.g. Bluedart AWB 987654321"
                           class="w-full bg-white border border-beige rounded-xl px-3 py-1.5 text-xs text-ink focus:outline-none focus:border-accent">
                  </div>
                  <div class="w-full sm:w-auto pt-2 sm:pt-4">
                    <button type="button" onclick="window.adminSaveOrderTracking(${order.id})"
                            class="w-full sm:w-auto bg-accent text-white px-4 py-1.5 rounded-xl font-medium hover:bg-ink transition shadow-sm text-xs">
                      Save Note
                    </button>
                  </div>
                </div>
              </div>
            </div>
          `;
        })
        .join('');
    } catch (err) {
      console.error('[orders] Load error:', err);
    }
  }

  window.adminUpdateOrderStatus = async function (orderId, newStatus, prevStatus) {
    if (newStatus === 'cancelled') {
      const confirmRelease = confirm(
        'Cancelling this order will restore its items back to product inventory stock. Continue?'
      );
      if (!confirmRelease) {
        loadOrders();
        return;
      }
    }

    try {
      const res = await fetch(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });

      if (res.ok) {
        showToast(`Order status updated to ${newStatus.toUpperCase()}`);
        loadOrders();
      } else {
        const err = await res.json().catch(() => null);
        alert(err?.error || 'Failed to update order status');
        loadOrders();
      }
    } catch {
      showToast('Network error updating status', 'error');
      loadOrders();
    }
  };

  window.adminSaveOrderTracking = async function (orderId) {
    const estInput = document.getElementById(`order_est_${orderId}`);
    const noteInput = document.getElementById(`order_note_${orderId}`);
    const delivery_estimate = estInput?.value?.trim() || '7 to 15 days';
    const tracking_note = noteInput?.value?.trim() || '';

    try {
      const res = await fetch(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delivery_estimate, tracking_note }),
      });

      if (res.ok) {
        showToast('Tracking & delivery estimate saved');
        loadOrders();
      } else {
        const err = await res.json().catch(() => null);
        alert(err?.error || 'Failed to update tracking details');
      }
    } catch {
      showToast('Network error updating tracking', 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // Categories Tab Logic
  // ---------------------------------------------------------------------------

  function renderCategoryModalGalleryThumbnails() {
    const container = document.getElementById('cModal_galleryThumbnails');
    const input = document.getElementById('cModal_galleryKeys');
    if (input) input.value = JSON.stringify(modalCategoryGallery);
    if (!container) return;

    if (!modalCategoryGallery.length) {
      container.innerHTML = '<span class="text-[11px] text-ink/40 p-2">No gallery photos added yet.</span>';
      return;
    }

    container.innerHTML = modalCategoryGallery.map(function (key, idx) {
      const src = resolveImageUrl(key);
      return `
        <div class="relative group w-14 h-16 rounded-xl overflow-hidden border border-beige bg-blush/20 shrink-0">
          <img src="${src}" alt="Gallery ${idx}" class="w-full h-full object-cover" onerror="this.onerror=null;this.src=(window.PLACEHOLDER_IMAGE||'')" />
          <button type="button" onclick="window.adminRemoveCategoryModalGalleryItem(${idx})"
                  class="absolute top-0.5 right-0.5 w-4 h-4 bg-red-600 hover:bg-red-700 text-white rounded-full flex items-center justify-center text-[10px] leading-none shadow transition"
                  title="Remove photo">&times;</button>
        </div>
      `;
    }).join('');
  }

  window.adminRemoveCategoryModalGalleryItem = function (idx) {
    modalCategoryGallery.splice(idx, 1);
    renderCategoryModalGalleryThumbnails();
  };

  function renderCreateCategoryGalleryThumbnails() {
    const container = document.getElementById('catGalleryThumbnails');
    const input = document.getElementById('catGalleryKeys');
    if (input) input.value = JSON.stringify(createCategoryGallery);
    if (!container) return;

    if (!createCategoryGallery.length) {
      container.innerHTML = '<span class="text-[10px] text-ink/40 p-1">No additional photos</span>';
      return;
    }

    container.innerHTML = createCategoryGallery.map(function (key, idx) {
      const src = resolveImageUrl(key);
      return `
        <div class="relative group w-10 h-12 rounded-lg overflow-hidden border border-beige bg-blush/20 shrink-0">
          <img src="${src}" alt="Photo ${idx}" class="w-full h-full object-cover" onerror="this.onerror=null;this.src=(window.PLACEHOLDER_IMAGE||'')" />
          <button type="button" onclick="window.adminRemoveCreateCategoryGalleryItem(${idx})"
                  class="absolute top-0.5 right-0.5 w-3.5 h-3.5 bg-red-600 hover:bg-red-700 text-white rounded-full flex items-center justify-center text-[9px] leading-none shadow transition"
                  title="Remove photo">&times;</button>
        </div>
      `;
    }).join('');
  }

  window.adminRemoveCreateCategoryGalleryItem = function (idx) {
    createCategoryGallery.splice(idx, 1);
    renderCreateCategoryGalleryThumbnails();
  };

  async function loadCategories() {
    try {
      const res = await fetch('/api/admin/categories', { cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 401) showLoginScreen();
        return;
      }
      cachedCategories = await res.json();

      const list = document.getElementById('categoriesList');
      if (!list) return;

      if (!cachedCategories || cachedCategories.length === 0) {
        list.innerHTML = '<p class="text-xs text-ink/50 py-4 text-center">No categories yet.</p>';
        return;
      }

      list.innerHTML = cachedCategories
        .map(function (cat) {
          const coverSrc = resolveImageUrl(cat.image_key);
          const galleryCount = Array.isArray(cat.gallery_keys) ? cat.gallery_keys.length : 0;
          return `
            <div class="py-3.5 flex items-center justify-between gap-3 text-xs border-b border-beige/40 last:border-b-0">
              <div class="flex items-center gap-3">
                <img src="${coverSrc}" alt="${escapeHtml(cat.name)}"
                     class="w-12 h-14 object-cover rounded-xl bg-blush/30 border border-beige shrink-0"
                     onerror="this.onerror=null;this.src=(window.PLACEHOLDER_IMAGE||'')" />
                <div>
                  <p class="font-semibold text-ink text-sm">${escapeHtml(cat.name)}</p>
                  <p class="text-ink/60 text-[11px] mt-0.5">
                    Slug: <code class="bg-cream px-1.5 py-0.5 rounded">${escapeHtml(cat.slug)}</code> &middot;
                    Order: ${cat.sort_order} &middot;
                    <span class="bg-blush/60 px-2 py-0.5 rounded-full font-medium text-ink">${cat.product_count} products</span> &middot;
                    <span class="text-accent font-medium">${galleryCount} gallery photos</span>
                  </p>
                  ${cat.image_key ? `<p class="text-ink/50 text-[10px] truncate max-w-xs mt-0.5">Cover: ${escapeHtml(cat.image_key)}</p>` : ''}
                </div>
              </div>
              <div class="flex items-center gap-2">
                <button type="button" onclick="window.adminEditCategory(${cat.id})"
                        class="bg-cream border border-beige hover:border-accent hover:text-accent px-3 py-1.5 rounded-xl text-xs font-medium transition">
                  Edit &amp; Photos
                </button>
                <button type="button" onclick="window.adminDeleteCategory(${cat.id}, '${escapeHtml(cat.name).replace(/'/g, "\\'")}', ${cat.product_count})"
                        class="bg-cream border border-beige hover:border-red-400 hover:text-red-700 px-3 py-1.5 rounded-xl text-xs font-medium transition">
                  Delete
                </button>
              </div>
            </div>
          `;
        })
        .join('');
    } catch (err) {
      console.error('[categories] Load error:', err);
    }
  }

  async function handleCreateCategory(e) {
    e.preventDefault();
    const name = document.getElementById('catName').value.trim();
    const slug = document.getElementById('catSlug').value.trim();
    const sort_order = parseInt(document.getElementById('catSortOrder').value, 10) || 0;
    const image_key = document.getElementById('catImageKey')?.value.trim() || undefined;

    if (!name) return;

    try {
      const res = await fetch('/api/admin/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          slug: slug || undefined,
          sort_order,
          image_key,
          gallery_keys: createCategoryGallery,
        }),
      });

      if (res.ok) {
        document.getElementById('catName').value = '';
        document.getElementById('catSlug').value = '';
        const imgInput = document.getElementById('catImageKey');
        if (imgInput) imgInput.value = '';
        createCategoryGallery = [];
        renderCreateCategoryGalleryThumbnails();
        showToast('Category created');
        loadCategories();
      } else {
        const err = await res.json().catch(() => null);
        alert(err?.error || 'Failed to create category');
      }
    } catch {
      showToast('Network error creating category', 'error');
    }
  }

  window.adminEditCategory = function (id) {
    const cat = cachedCategories.find(c => c.id === id);
    if (!cat) return;
    openCategoryModal(cat);
  };

  function openCategoryModal(cat) {
    const modal = document.getElementById('categoryModal');
    if (!modal) return;
    document.getElementById('cModal_id').value = cat.id;
    document.getElementById('cModal_name').value = cat.name || '';
    document.getElementById('cModal_slug').value = cat.slug || '';
    document.getElementById('cModal_sortOrder').value = cat.sort_order || 0;
    document.getElementById('cModal_imageKey').value = cat.image_key || '';
    document.getElementById('cModal_coverPreview').src = resolveImageUrl(cat.image_key);

    modalCategoryGallery = Array.isArray(cat.gallery_keys) ? [...cat.gallery_keys] : [];
    renderCategoryModalGalleryThumbnails();

    modal.classList.remove('hidden');
    modal.scrollTop = 0;
    const catBodyEl = document.getElementById('categoryModalBody');
    if (catBodyEl) catBodyEl.scrollTop = 0;
  }

  async function handleCategoryModalSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('cModal_id').value;
    const name = document.getElementById('cModal_name').value.trim();
    const slug = document.getElementById('cModal_slug').value.trim();
    const sort_order = parseInt(document.getElementById('cModal_sortOrder').value, 10) || 0;
    const image_key = document.getElementById('cModal_imageKey').value.trim() || null;

    if (!name) {
      alert('Please enter a category name');
      return;
    }

    const payload = {
      name,
      slug: slug || undefined,
      sort_order,
      image_key,
      gallery_keys: modalCategoryGallery,
    };

    const saveBtn = document.getElementById('saveCategoryModalBtn');
    saveBtn.disabled = true;

    try {
      const res = await fetch(`/api/admin/categories/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        showToast('Category updated successfully');
        document.getElementById('categoryModal').classList.add('hidden');
        loadCategories();
      } else {
        const err = await res.json().catch(() => null);
        alert(err?.error || 'Failed to update category');
      }
    } catch {
      showToast('Network error saving category', 'error');
    } finally {
      saveBtn.disabled = false;
    }
  }

  window.adminDeleteCategory = async function (id, name, productCount) {
    let force = false;
    if (productCount > 0) {
      if (!confirm(`Warning: Category "${name}" contains ${productCount} product(s). Force delete category?`)) {
        return;
      }
      force = true;
    } else if (!confirm(`Delete category "${name}"?`)) {
      return;
    }

    try {
      const res = await fetch(`/api/admin/categories/${id}${force ? '?force=true' : ''}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        showToast(`Category "${name}" deleted`);
        loadCategories();
      } else {
        const err = await res.json().catch(() => null);
        alert(err?.error || 'Failed to delete category');
      }
    } catch {
      showToast('Network error', 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // Reviews Tab Logic
  // ---------------------------------------------------------------------------

  async function loadAdminReviews() {
    const container = document.getElementById('adminReviewsList');
    if (!container) return;

    container.innerHTML = '<p class="text-xs text-ink/50 py-8 text-center">Loading customer reviews...</p>';

    try {
      const res = await fetch('/api/admin/reviews', { cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 401) showLoginScreen();
        return;
      }
      const reviews = await res.json();

      if (!reviews || reviews.length === 0) {
        container.innerHTML = '<div class="bg-white/70 p-8 rounded-3xl border border-beige text-center text-xs text-ink/60">No reviews yet.</div>';
        return;
      }

      container.innerHTML = reviews
        .map(function (rev) {
          const stars = '★'.repeat(Math.max(1, Math.min(5, rev.rating || 5)));
          const dateStr = rev.created_at ? new Date(rev.created_at).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Recent';
          const verifiedBadge = rev.is_verified || rev.order_ref
            ? '<span class="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-medium">Verified Customer</span>'
            : '';

          const mediaHtml =
            Array.isArray(rev.media) && rev.media.length > 0
              ? `
              <div class="flex flex-wrap gap-2 pt-2">
                ${rev.media
                  .map(function (m) {
                    if (m.media_type === 'video') {
                      return `
                      <div class="rounded-xl overflow-hidden border border-beige bg-black/5">
                        <video src="${m.url}" controls class="w-36 h-28 object-cover rounded-xl" preload="metadata"></video>
                      </div>
                    `;
                    }
                    return `
                    <a href="${m.url}" target="_blank" rel="noopener noreferrer"
                       class="block w-16 h-20 rounded-xl overflow-hidden border border-beige hover:border-accent shrink-0 transition" title="Open photo in new tab">
                      <img src="${m.url}" alt="Review photo" class="w-full h-full object-cover">
                    </a>
                  `;
                  })
                  .join('')}
              </div>
            `
              : '';

          return `
            <div class="bg-white/80 p-5 rounded-3xl border border-beige shadow-sm flex flex-col sm:flex-row justify-between sm:items-start gap-4">
              <div class="space-y-1.5 flex-1">
                <div class="flex items-center gap-2">
                  <span class="font-serif font-bold text-ink text-sm">${escapeHtml(rev.reviewer_name)}</span>
                  ${verifiedBadge}
                  <span class="text-xs text-amber-500 tracking-wider font-semibold">${stars}</span>
                </div>
                <p class="text-xs text-ink/80 leading-relaxed">${escapeHtml(rev.comment)}</p>
                ${mediaHtml}
                <div class="flex items-center gap-3 text-[11px] text-ink/50 pt-1">
                  <span>${dateStr}</span>
                  ${rev.order_ref ? `<span>&middot; Ref: <code class="font-mono bg-cream px-1 rounded">${escapeHtml(rev.order_ref)}</code></span>` : ''}
                </div>
              </div>
              <div class="shrink-0">
                <button type="button" onclick="window.adminDeleteReview(${rev.id}, '${escapeHtml(rev.reviewer_name)}')"
                        class="bg-cream border border-beige hover:border-red-400 hover:text-red-700 px-3.5 py-1.5 rounded-xl text-xs font-medium transition shadow-sm">
                  Delete
                </button>
              </div>
            </div>
          `;
        })
        .join('');
    } catch (err) {
      console.error('[reviews] Load error:', err);
      container.innerHTML = '<div class="text-xs text-red-600 py-4 text-center">Failed to load reviews.</div>';
    }
  }

  window.adminDeleteReview = async function (id, name) {
    if (!confirm(`Are you sure you want to delete the review by "${name}"?`)) return;

    try {
      const res = await fetch(`/api/admin/reviews/${id}`, { method: 'DELETE' });
      if (res.ok) {
        showToast('Review deleted');
        loadAdminReviews();
      } else {
        const err = await res.json().catch(() => null);
        alert(err?.error || 'Failed to delete review');
      }
    } catch {
      showToast('Network error deleting review', 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // Storefront & Hero Tab Logic
  // ---------------------------------------------------------------------------

  async function loadStorefrontSettings() {
    try {
      const res = await fetch('/api/admin/settings', { cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 401) showLoginScreen();
        return;
      }
      const s = await res.json();

      document.getElementById('set_heroName').value = s.hero_name || '';
      document.getElementById('set_brandName').value = s.brand_name || '';
      document.getElementById('set_heroTagline').value = s.hero_tagline || '';
      document.getElementById('set_heroBio').value = s.hero_bio || '';
      document.getElementById('set_heroImageKey').value = s.hero_image_key || '';
      const logoKeyEl = document.getElementById('set_logoImageKey');
      if (logoKeyEl) logoKeyEl.value = s.logo_image_key || '';
      document.getElementById('set_whatsapp').value = s.whatsapp_number || '';
      document.getElementById('set_contactPhone').value = s.contact_phone || '';
      const emailEl = document.getElementById('set_contactEmail');
      if (emailEl) emailEl.value = '';
      document.getElementById('set_instagramUrl').value = s.instagram_url || '';
      const igLbl1 = document.getElementById('set_instagramLabel');
      if (igLbl1) igLbl1.value = s.instagram_label || 'demo-boutique';
      const igUrl2 = document.getElementById('set_instagramUrl2');
      if (igUrl2) igUrl2.value = s.instagram_url_2 || '';
      const igLbl2 = document.getElementById('set_instagramLabel2');
      if (igLbl2) igLbl2.value = s.instagram_label_2 || 'Demo Studio';
      const sizeChartKeyEl = document.getElementById('set_sizeChartImageKey');
      if (sizeChartKeyEl) sizeChartKeyEl.value = s.size_chart_image_key || 'size-chart.jpeg';

      const codAdvanceEl = document.getElementById('set_codAdvance');
      if (codAdvanceEl) {
        codAdvanceEl.value = Math.round((Number(s.cod_advance_paise) || 20000) / 100);
      }
      document.getElementById('set_threshold').value = s.low_stock_threshold || '3';
      document.getElementById('set_footerNote').value = s.footer_note || '';

      document.getElementById('heroPreviewImg').src = resolveImageUrl(s.hero_image_key);
      const logoPreview = document.getElementById('logoPreviewImg');
      if (logoPreview) logoPreview.src = resolveImageUrl(s.logo_image_key || 'logo.png');
      const sizeChartPreview = document.getElementById('sizeChartPreviewImg');
      if (sizeChartPreview) sizeChartPreview.src = resolveImageUrl(s.size_chart_image_key || 'size-chart.jpeg');
    } catch (err) {
      console.error('[settings] Load error:', err);
    }
  }

  async function handleStorefrontSettingsSubmit(e) {
    e.preventDefault();
    const payload = {
      hero_name: document.getElementById('set_heroName').value,
      brand_name: document.getElementById('set_brandName').value,
      hero_tagline: document.getElementById('set_heroTagline').value,
      hero_bio: document.getElementById('set_heroBio').value,
      hero_image_key: document.getElementById('set_heroImageKey').value,
      logo_image_key: document.getElementById('set_logoImageKey')?.value || '',
      whatsapp_number: document.getElementById('set_whatsapp').value,
      contact_phone: document.getElementById('set_contactPhone').value,
      contact_email: '',
      instagram_url: document.getElementById('set_instagramUrl').value,
      instagram_label: document.getElementById('set_instagramLabel')?.value || 'demo-boutique',
      instagram_url_2: document.getElementById('set_instagramUrl2')?.value || '',
      instagram_label_2: document.getElementById('set_instagramLabel2')?.value || 'Demo Studio',
      size_chart_image_key: document.getElementById('set_sizeChartImageKey')?.value || 'size-chart.jpeg',
      cod_advance_paise: String(Math.round(Number(document.getElementById('set_codAdvance')?.value || 0) * 100)),
      low_stock_threshold: document.getElementById('set_threshold').value,
      footer_note: document.getElementById('set_footerNote').value,
    };

    const btn = document.getElementById('saveSettingsBtn');
    btn.disabled = true;

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        showToast('Storefront settings updated successfully!');
      } else {
        alert('Failed to update settings.');
      }
    } catch {
      showToast('Network error saving settings', 'error');
    } finally {
      btn.disabled = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------------------

  function initAdmin() {
    checkAuth();

    // Login wiring
    document.getElementById('loginForm')?.addEventListener('submit', handleLogin);
    document.getElementById('logoutBtn')?.addEventListener('click', handleLogout);

    // Password visibility toggle
    document.getElementById('togglePasswordBtn')?.addEventListener('click', function () {
      const input = document.getElementById('adminPassword');
      if (input) {
        input.type = input.type === 'password' ? 'text' : 'password';
      }
    });

    // Nav tabs
    document.querySelectorAll('.nav-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const tab = this.getAttribute('data-tab');
        if (tab) switchTab(tab);
      });
    });

    // Product search & filter
    document.getElementById('prodSearchInput')?.addEventListener('input', renderProductsList);
    document.getElementById('prodCategoryFilter')?.addEventListener('change', renderProductsList);
    document.getElementById('addProductBtn')?.addEventListener('click', () => openProductModal(null));
    document.getElementById('closeProductModalBtn')?.addEventListener('click', () => {
      document.getElementById('productModal').classList.add('hidden');
    });
    document.getElementById('cancelProductBtn')?.addEventListener('click', () => {
      document.getElementById('productModal').classList.add('hidden');
    });
    document.getElementById('productForm')?.addEventListener('submit', handleProductFormSubmit);

    // Modal Image Uploads
    document.getElementById('pForm_fileUpload')?.addEventListener('change', function (e) {
      const file = e.target.files?.[0];
      const statusEl = document.getElementById('pForm_uploadStatus');
      handleImageUpload(file, statusEl, function (key) {
        document.getElementById('pForm_imageKey').value = key;
        document.getElementById('pForm_coverPreview').src = resolveImageUrl(key);
      });
    });

    document.getElementById('pForm_galleryUpload')?.addEventListener('change', async function (e) {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      const statusEl = document.getElementById('pForm_galleryUploadStatus');
      let uploadedCount = 0;
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (statusEl) statusEl.textContent = `Uploading ${i + 1} of ${files.length}...`;
        const formData = new FormData();
        formData.append('file', file);
        try {
          const res = await fetch('/api/admin/upload', {
            method: 'POST',
            body: formData,
          });
          const data = await res.json().catch(() => null);
          if (res.ok && data?.key) {
            modalProductGallery.push(data.key);
            uploadedCount++;
          }
        } catch {
          // ignore error for individual file, continue loop
        }
      }
      if (statusEl) {
        statusEl.textContent = `Uploaded ${uploadedCount} of ${files.length} file(s) successfully!`;
      }
      renderProductGalleryThumbnails();
      e.target.value = '';
    });

    // Hero Photo Upload
    document.getElementById('heroImageFileInput')?.addEventListener('change', function (e) {
      const file = e.target.files?.[0];
      const statusEl = document.getElementById('heroUploadStatus');
      handleImageUpload(file, statusEl, function (key) {
        document.getElementById('set_heroImageKey').value = key;
        document.getElementById('heroPreviewImg').src = resolveImageUrl(key);
      });
    });

    // Logo Photo Upload
    document.getElementById('logoImageFileInput')?.addEventListener('change', function (e) {
      const file = e.target.files?.[0];
      const statusEl = document.getElementById('logoUploadStatus');
      handleImageUpload(file, statusEl, function (key) {
        document.getElementById('set_logoImageKey').value = key;
        const logoPreview = document.getElementById('logoPreviewImg');
        if (logoPreview) logoPreview.src = resolveImageUrl(key);
      });
    });

    // Size Chart Photo Upload
    document.getElementById('sizeChartFileInput')?.addEventListener('change', function (e) {
      const file = e.target.files?.[0];
      const statusEl = document.getElementById('sizeChartUploadStatus');
      handleImageUpload(file, statusEl, function (key) {
        const input = document.getElementById('set_sizeChartImageKey');
        if (input) input.value = key;
        const preview = document.getElementById('sizeChartPreviewImg');
        if (preview) preview.src = resolveImageUrl(key);
      });
    });

    // Category Modal Wiring
    document.getElementById('closeCategoryModalBtn')?.addEventListener('click', () => {
      document.getElementById('categoryModal')?.classList.add('hidden');
    });
    document.getElementById('cancelCategoryModalBtn')?.addEventListener('click', () => {
      document.getElementById('categoryModal')?.classList.add('hidden');
    });
    document.getElementById('categoryModalForm')?.addEventListener('submit', handleCategoryModalSubmit);

    document.getElementById('cModal_coverUpload')?.addEventListener('change', function (e) {
      const file = e.target.files?.[0];
      const statusEl = document.getElementById('cModal_coverUploadStatus');
      handleImageUpload(file, statusEl, function (key) {
        document.getElementById('cModal_imageKey').value = key;
        document.getElementById('cModal_coverPreview').src = resolveImageUrl(key);
      });
    });

    document.getElementById('cModal_galleryUpload')?.addEventListener('change', function (e) {
      const file = e.target.files?.[0];
      const statusEl = document.getElementById('cModal_galleryUploadStatus');
      handleImageUpload(file, statusEl, function (key) {
        modalCategoryGallery.push(key);
        renderCategoryModalGalleryThumbnails();
      });
    });

    // Create Category Form File Uploads
    document.getElementById('catCoverUpload')?.addEventListener('change', function (e) {
      const file = e.target.files?.[0];
      const statusEl = document.getElementById('catCoverUploadStatus');
      handleImageUpload(file, statusEl, function (key) {
        document.getElementById('catImageKey').value = key;
      });
    });

    document.getElementById('catGalleryUpload')?.addEventListener('change', function (e) {
      const file = e.target.files?.[0];
      const statusEl = document.getElementById('catGalleryUploadStatus');
      handleImageUpload(file, statusEl, function (key) {
        createCategoryGallery.push(key);
        renderCreateCategoryGalleryThumbnails();
      });
    });

    // Order search & filters
    document.getElementById('orderSearchBtn')?.addEventListener('click', loadOrders);
    document.getElementById('orderSearchInput')?.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') loadOrders();
    });

    document.querySelectorAll('.order-filter-chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        document.querySelectorAll('.order-filter-chip').forEach(c => {
          c.className = 'order-filter-chip px-3 py-1.5 rounded-full bg-cream border border-beige hover:bg-blush/40';
        });
        this.className = 'order-filter-chip px-3 py-1.5 rounded-full bg-accent text-white';
        currentOrderStatusFilter = this.getAttribute('data-status') || 'all';
        loadOrders();
      });
    });

    // Categories
    document.getElementById('createCategoryForm')?.addEventListener('submit', handleCreateCategory);

    // Reviews Refresh
    document.getElementById('refreshReviewsBtn')?.addEventListener('click', loadAdminReviews);

    // Storefront Settings
    document.getElementById('storefrontSettingsForm')?.addEventListener('submit', handleStorefrontSettingsSubmit);

    // Live Integrations Status & Webhook Copy
    document.getElementById('refreshIntegrationsBtn')?.addEventListener('click', function () {
      loadIntegrationsStatus();
      showToast('Integrations status refreshed');
    });

    document.getElementById('copyWebhookBtn')?.addEventListener('click', function () {
      const webhookInput = document.getElementById('integ_webhook_url');
      if (webhookInput) {
        navigator.clipboard?.writeText(webhookInput.value).then(() => {
          showToast('Webhook URL copied to clipboard');
        }).catch(() => {
          webhookInput.select();
          document.execCommand('copy');
          showToast('Webhook URL copied to clipboard');
        });
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAdmin);
  } else {
    initAdmin();
  }
})(window, document);
