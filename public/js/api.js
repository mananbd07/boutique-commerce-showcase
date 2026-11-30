(function (window) {
  'use strict';

  const API_BASE = '/api';
  const IMAGE_BASE = '/images';
  const PLACEHOLDER_IMAGE =
    "data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%27600%27%20height=%27800%27%3E%3Crect%20width=%27600%27%20height=%27800%27%20fill=%27%23E8D5C4%27/%3E%3Ctext%20x=%27300%27%20y=%27400%27%20font-family=%27Georgia,serif%27%20font-size=%2748%27%20fill=%27%232E2A27%27%20text-anchor=%27middle%27%3Epackingtoprofit%3C/text%3E%3C/svg%3E";

  const inrFormatter = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  });

  /**
   * Build the public URL for an R2 object key.
   * Seed data stores raw keys such as "cloud-knit.jpg".
   * Returns a self-contained placeholder when the key is missing.
   */
  function imageUrl(key) {
    if (typeof key !== 'string') {
      return PLACEHOLDER_IMAGE;
    }

    const raw = key.trim();
    if (!raw) {
      return PLACEHOLDER_IMAGE;
    }

    if (/^(?:https?:)?\/\//i.test(raw)) {
      return raw;
    }

    if (raw.startsWith('/images/') || raw.startsWith('/api/images/')) {
      return raw;
    }

    const cleanKey = raw.replace(/^\/+/, '');
    if (!cleanKey) {
      return PLACEHOLDER_IMAGE;
    }

    const encodedKey = cleanKey
      .split('/')
      .map(function (segment) {
        return encodeURIComponent(segment);
      })
      .join('/');

    return `${IMAGE_BASE}/${encodedKey}`;
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, function (character) {
      const entities = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };
      return entities[character];
    });
  }

  /**
   * Prices are stored in paise. Format them as whole-rupee INR values.
   */
  function formatPrice(paise) {
    const amount = Number(paise);
    return inrFormatter.format((Number.isFinite(amount) ? amount : 0) / 100);
  }

  /**
   * Fetch JSON from the Worker API.
   * Accepts either "/settings" or "/api/settings".
   */
  async function api(path) {
    if (typeof path !== 'string' || !path.trim()) {
      throw new Error('API path is required');
    }

    const cleanPath = path.trim();
    const isApiPath = cleanPath === '/api' || cleanPath.startsWith('/api/');
    const pathWithSlash = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
    const url = isApiPath ? cleanPath : `${API_BASE}${pathWithSlash}`;

    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });

    let payload = null;
    const contentType = response.headers.get('content-type') || '';

    if (response.status !== 204) {
      if (contentType.includes('application/json')) {
        payload = await response.json().catch(function () {
          return null;
        });
      } else {
        const text = await response.text().catch(function () {
          return '';
        });
        payload = text || null;
      }
    }

    if (!response.ok) {
      let message = `Request failed (${response.status})`;

      if (payload && typeof payload === 'object' && typeof payload.error === 'string') {
        message = payload.error;
      } else if (typeof payload === 'string' && payload.trim()) {
        message = payload.trim();
      }

      throw new Error(message);
    }

    return payload;
  }

  /**
   * Hover Slideshow Helper
   * Automatically cycles through images on mouseenter and resets on mouseleave.
   */
  function initHoverSlideshow(root) {
    const scope = root && root.querySelectorAll ? root : document;
    const cards = scope.querySelectorAll('.card-slideshow, [data-slideshow]');

    cards.forEach(function (card) {
      if (card.__hasSlideshow) return;
      card.__hasSlideshow = true;

      const raw = card.getAttribute('data-images');
      if (!raw) return;

      let images = [];
      try {
        images = JSON.parse(raw);
      } catch {
        images = raw.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      }

      if (!Array.isArray(images) || images.length <= 1) return;

      const imgEl = card.querySelector('.slideshow-img, img');
      if (!imgEl) return;

      // Preload images
      images.forEach(function (url) {
        if (url && typeof url === 'string') {
          const img = new Image();
          img.src = url.startsWith('http') || url.startsWith('/') ? url : imageUrl(url);
        }
      });

      const dotsContainer = card.querySelector('.slideshow-dots');
      const dots = dotsContainer ? Array.from(dotsContainer.querySelectorAll('.slideshow-dot')) : [];

      let currentIndex = 0;
      let timer = null;

      function updateActiveImage(idx) {
        currentIndex = idx % images.length;
        const targetSrc = images[currentIndex];
        const fullSrc = targetSrc.startsWith('http') || targetSrc.startsWith('/') ? targetSrc : imageUrl(targetSrc);
        imgEl.src = fullSrc;

        dots.forEach(function (dot, i) {
          if (i === currentIndex) {
            dot.classList.remove('bg-white/50');
            dot.classList.add('bg-white', 'scale-125');
          } else {
            dot.classList.remove('bg-white', 'scale-125');
            dot.classList.add('bg-white/50');
          }
        });
      }

      let initialShiftTimeout = null;

      card.addEventListener('mouseenter', function () {
        if (timer) clearInterval(timer);
        if (initialShiftTimeout) clearTimeout(initialShiftTimeout);

        // Fast initial switch on mouseenter (~180ms delay)
        initialShiftTimeout = setTimeout(function () {
          updateActiveImage(currentIndex + 1);
          // And cycle every 650ms
          timer = setInterval(function () {
            updateActiveImage(currentIndex + 1);
          }, 650);
        }, 180);
      });

      card.addEventListener('mouseleave', function () {
        if (initialShiftTimeout) {
          clearTimeout(initialShiftTimeout);
          initialShiftTimeout = null;
        }
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
        updateActiveImage(0);
      });
    });
  }

  /**
   * Global Size Chart Modal Controls
   */
  function openSizeChartModal() {
    const modal = document.getElementById('sizeChartModal');
    if (modal) {
      modal.classList.remove('hidden');
      document.body.style.overflow = 'hidden';
    }
  }

  function closeSizeChartModal() {
    const modal = document.getElementById('sizeChartModal');
    if (modal) {
      modal.classList.add('hidden');
      document.body.style.overflow = '';
    }
  }

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeSizeChartModal();
  });

  /**
   * Global Product Search Bar Helper
   * Debounced live search dropdown against /api/products?q=...
   */
  function initGlobalSearch(inputSelector, dropdownSelector) {
    const input = typeof inputSelector === 'string' ? document.querySelector(inputSelector) : inputSelector;
    const dropdown = typeof dropdownSelector === 'string' ? document.querySelector(dropdownSelector) : dropdownSelector;
    if (!input || !dropdown) return;

    let debounceTimer = null;

    async function performSearch(query) {
      const q = query.trim();
      if (!q) {
        dropdown.classList.add('hidden');
        dropdown.innerHTML = '';
        return;
      }

      dropdown.innerHTML = '<div class="p-4 text-xs text-ink/50 text-center">Searching boutique collection...</div>';
      dropdown.classList.remove('hidden');

      try {
        const res = await fetch(`/api/products?q=${encodeURIComponent(q)}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('Search failed');
        const products = await res.json();

        if (!Array.isArray(products) || products.length === 0) {
          dropdown.innerHTML = `
            <div class="p-6 text-center text-xs text-ink/60">
              <p class="font-medium text-ink">No products found</p>
              <p class="text-[11px] text-ink/40 mt-1">Try searching for tweed, jacket, blazer, or code (e.g. PTP-001)</p>
            </div>
          `;
          return;
        }

        dropdown.innerHTML = `
          <div class="max-h-80 overflow-y-auto divide-y divide-beige/40 p-2">
            ${products.slice(0, 8).map(function (p) {
              const img = imageUrl(p.image_key || p.images?.[0]);
              const inStock = (p.total_stock || 0) > 0;
              const code = p.product_code || `PTP-${String(p.id).padStart(3, '0')}`;
              return `
                <a href="/product.html?slug=${encodeURIComponent(p.slug)}"
                   class="flex items-center gap-3 p-2.5 rounded-xl hover:bg-blush/30 transition group">
                  <img src="${img}" alt="${escapeHtml(p.name)}" class="w-12 h-14 object-cover rounded-lg bg-blush/40 shrink-0" onerror="this.onerror=null;this.src=(window.PLACEHOLDER_IMAGE||'')">
                  <div class="flex-1 min-w-0">
                    <div class="flex items-center gap-2">
                      <p class="text-xs font-semibold text-ink group-hover:text-accent transition truncate">${escapeHtml(p.name)}</p>
                      <span class="text-[9px] font-mono font-medium px-1.5 py-0.5 rounded bg-cream border border-beige/80 text-ink/70 shrink-0">${escapeHtml(code)}</span>
                    </div>
                    <div class="flex items-center gap-2 mt-1">
                      <span class="text-xs font-serif font-bold text-accent">${formatPrice(p.price)}</span>
                      <span class="text-[10px] ${inStock ? 'text-emerald-700' : 'text-rose-600'} font-medium">
                        ${inStock ? 'In Stock' : 'Sold Out'}
                      </span>
                    </div>
                  </div>
                </a>
              `;
            }).join('')}
          </div>
        `;
      } catch (err) {
        dropdown.innerHTML = '<div class="p-4 text-xs text-rose-600 text-center">Unable to load search results.</div>';
      }
    }

    input.addEventListener('input', function () {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        performSearch(input.value);
      }, 250);
    });

    input.addEventListener('focus', function () {
      if (input.value.trim()) {
        performSearch(input.value);
      }
    });

    document.addEventListener('click', function (e) {
      if (!input.contains(e.target) && !dropdown.contains(e.target)) {
        dropdown.classList.add('hidden');
      }
    });

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        dropdown.classList.add('hidden');
      }
    });
  }

  window.api = api;
  window.imageUrl = imageUrl;
  window.escapeHtml = escapeHtml;
  window.formatPrice = formatPrice;
  window.PLACEHOLDER_IMAGE = PLACEHOLDER_IMAGE;
  window.initHoverSlideshow = initHoverSlideshow;
  window.initGlobalSearch = initGlobalSearch;
  window.openSizeChartModal = openSizeChartModal;
  window.closeSizeChartModal = closeSizeChartModal;
})(window);
