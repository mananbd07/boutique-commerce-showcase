const CART_KEY = 'boutique_cart';

function toInteger(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.floor(number) : fallback;
}

function normalizeCartItem(item) {
  if (!item || typeof item !== 'object') return null;

  const productId = toInteger(item.productId, NaN);
  const price = toInteger(item.price, NaN);
  const name = typeof item.name === 'string' ? item.name.trim() : '';

  if (!Number.isFinite(productId) || !Number.isFinite(price) || !name) {
    return null;
  }

  const hasMaxStock =
    item.maxStock !== undefined && item.maxStock !== null && item.maxStock !== '';
  const maxStock = hasMaxStock ? Math.max(0, toInteger(item.maxStock, 0)) : 99;
  const quantity = Math.min(
    Math.max(1, toInteger(item.quantity ?? item.qty, 1)),
    Math.max(0, maxStock)
  );
  const image =
    typeof item.image === 'string'
      ? item.image
      : typeof item.imageKey === 'string'
        ? item.imageKey
        : '';
  const size = typeof item.size === 'string' ? item.size : '';

  return { productId, name, price, image, size, quantity, maxStock };
}

function getCart() {
  try {
    const raw = localStorage.getItem(CART_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .map(normalizeCartItem)
      .filter(function (item) {
        return item && item.maxStock > 0;
      });
  } catch (error) {
    console.error('[cart] Could not read cart:', error);
    return [];
  }
}

function saveCart(cart) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
  } catch (error) {
    console.error('[cart] Could not save cart:', error);
  }

  renderCartCount();
  renderCartItems();
}

function addToCart(item) {
  const normalized = normalizeCartItem(item);

  if (!normalized || normalized.maxStock <= 0) {
    return false;
  }

  const cart = getCart();
  const existing = cart.find(function (entry) {
    return entry.productId === normalized.productId && entry.size === normalized.size;
  });

  if (existing) {
    existing.maxStock = Math.max(existing.maxStock, normalized.maxStock);
    existing.quantity = Math.min(
      existing.quantity + normalized.quantity,
      existing.maxStock
    );
  } else {
    cart.push(normalized);
  }

  saveCart(cart);
  return true;
}

function updateQty(index, quantity) {
  const cart = getCart();
  const item = cart[index];

  if (!item) return;

  const max = Math.max(1, item.maxStock);
  const next = Math.min(max, Math.max(1, toInteger(quantity, item.quantity)));

  if (next === item.quantity) return;

  item.quantity = next;
  saveCart(cart);
}

function changeQty(index, delta) {
  const cart = getCart();
  const item = cart[index];

  if (!item) return;

  updateQty(index, item.quantity + toInteger(delta, 0));
}

function removeItem(index) {
  const cart = getCart();

  if (index < 0 || index >= cart.length) return;

  cart.splice(index, 1);
  saveCart(cart);
}

function cartSubtotal() {
  return getCart().reduce(function (sum, item) {
    return sum + item.price * item.quantity;
  }, 0);
}

function cartImage(image) {
  if (typeof imageUrl === 'function') {
    return imageUrl(image);
  }

  return image || (typeof PLACEHOLDER_IMAGE === 'string' ? PLACEHOLDER_IMAGE : '');
}

function cartEscape(value) {
  if (typeof escapeHtml === 'function') {
    return escapeHtml(value);
  }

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

function cartPrice(paise) {
  if (typeof formatPrice === 'function') {
    return formatPrice(paise);
  }

  return `₹${Math.round((Number(paise) || 0) / 100)}`;
}

function renderCartCount() {
  const element = document.getElementById('cartCount');
  if (!element) return;

  const count = getCart().reduce(function (sum, item) {
    return sum + item.quantity;
  }, 0);

  element.textContent = String(count);
}

function renderCartItems() {
  const container = document.getElementById('cartItems');
  if (!container) return;

  const cart = getCart();

  if (!cart.length) {
    container.innerHTML =
      '<p class="text-sm text-ink/60">Your cart is empty. Add something you love.</p>';
  } else {
    container.innerHTML = cart
      .map(function (item, index) {
        const max = Math.max(1, item.maxStock);
        const canDecrease = item.quantity > 1;
        const canIncrease = item.quantity < max;
        const image = cartImage(item.image);
        const name = cartEscape(item.name);
        const size = cartEscape(item.size);

        return `
          <div class="flex gap-3 items-start">
            <img src="${image}" alt="${name}" class="w-16 h-20 object-cover rounded-xl bg-blush/30" loading="lazy"
                 onerror="this.onerror=null;this.src=(window.PLACEHOLDER_IMAGE||'')">
            <div class="flex-1 min-w-0">
              <p class="text-sm font-medium truncate">${name}</p>
              <p class="text-xs text-ink/60">Size ${size || '—'}</p>
              <p class="text-xs text-ink/60">${cartPrice(item.price)} each</p>
              <div class="flex items-center gap-2 mt-2">
                <button type="button" onclick="changeQty(${index}, -1)" ${canDecrease ? '' : 'disabled'}
                        class="px-2 border rounded disabled:opacity-40" aria-label="Decrease quantity">−</button>
                <span class="text-sm min-w-6 text-center">${item.quantity}</span>
                <button type="button" onclick="changeQty(${index}, 1)" ${canIncrease ? '' : 'disabled'}
                        class="px-2 border rounded disabled:opacity-40" aria-label="Increase quantity">+</button>
                <button type="button" onclick="removeItem(${index})" class="text-xs text-accent underline ml-2">Remove</button>
              </div>
              ${canIncrease ? '' : `<p class="text-[11px] text-ink/50 mt-1">Max ${max} available</p>`}
            </div>
            <p class="text-sm font-medium whitespace-nowrap">${cartPrice(item.price * item.quantity)}</p>
          </div>
        `;
      })
      .join('');
  }

  const subtotal = document.getElementById('cartSubtotal');
  if (subtotal) {
    subtotal.textContent = cartPrice(cartSubtotal());
  }
}

function openCart() {
  const drawer = document.getElementById('cartDrawer');
  const overlay = document.getElementById('cartOverlay');

  if (drawer) drawer.classList.remove('translate-x-full');
  if (overlay) overlay.classList.remove('hidden');

  document.body.classList.add('overflow-hidden');
}

function closeCart() {
  const drawer = document.getElementById('cartDrawer');
  const overlay = document.getElementById('cartOverlay');

  if (drawer) drawer.classList.add('translate-x-full');
  if (overlay) overlay.classList.add('hidden');

  document.body.classList.remove('overflow-hidden');
}

function initCartUI() {
  renderCartCount();
  renderCartItems();

  const cartButton = document.getElementById('cartButton');
  const closeButton = document.getElementById('closeCart');
  const overlay = document.getElementById('cartOverlay');

  if (cartButton) cartButton.addEventListener('click', openCart);
  if (closeButton) closeButton.addEventListener('click', closeCart);
  if (overlay) overlay.addEventListener('click', closeCart);

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeCart();
  });
}

window.openCart = openCart;
window.closeCart = closeCart;
window.changeQty = changeQty;
window.removeItem = removeItem;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initCartUI);
} else {
  initCartUI();
}
