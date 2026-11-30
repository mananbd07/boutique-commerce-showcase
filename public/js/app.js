(function () {
  'use strict';

  const FALLBACK_IMAGE =
    (typeof PLACEHOLDER_IMAGE === 'string' && PLACEHOLDER_IMAGE) ||
    "data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%27600%27%20height=%27800%27%3E%3Crect%20width=%27600%27%20height=%27800%27%20fill=%27%23E8D5C4%27/%3E%3Ctext%20x=%27300%27%20y=%27400%27%20font-family=%27Georgia,serif%27%20font-size=%2748%27%20fill=%27%232E2A27%27%20text-anchor=%27middle%27%3Epackingtoprofit%3C/text%3E%3C/svg%3E";

  function byId(id) {
    return document.getElementById(id);
  }

  function setText(id, value) {
    const element = byId(id);
    if (element && value !== undefined && value !== null) {
      element.textContent = String(value);
    }
  }

  function setImageSrc(image, src) {
    if (!image) return;

    image.onerror = function () {
      this.onerror = null;
      this.src = '/logo.png';
    };
    image.src = src || '/logo.png';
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

  function renderStars(rating) {
    const r = Math.min(5, Math.max(1, Math.round(Number(rating) || 5)));
    let stars = '';
    for (let i = 1; i <= 5; i++) {
      stars += `<span class="${i <= r ? 'text-accent' : 'text-beige'}">★</span>`;
    }
    return stars;
  }

  function applySettings(settings) {
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
      return;
    }

    setText('heroTagline', settings.hero_tagline);
    setText('heroName', settings.hero_name);
    setText('heroBio', settings.hero_bio);
    setText('footerPolicies', settings.footer_policies);

    // Contact: WhatsApp only at +91 9876543210 (no tel:, no call mentions)
    const phone = settings.contact_phone || settings.footer_contact || '+91 9876543210';
    const phoneLink = byId('footerContactPhone');
    if (phoneLink) {
      phoneLink.href = 'https://wa.me/919876543210';
      phoneLink.target = '_blank';
      phoneLink.rel = 'noopener noreferrer';
      phoneLink.textContent = `WhatsApp: ${phone}`;
    }

    // Dual Instagram Links
    const ig1Link = byId('footerInstagram1');
    const ig1Label = byId('footerInstagramLabel1');
    const ig1Url = settings.instagram_url || 'https://instagram.com/demo-boutique';
    const ig1Name = settings.instagram_label || 'demo-boutique';
    if (ig1Link) ig1Link.href = ig1Url;
    if (ig1Label) ig1Label.textContent = ig1Name.startsWith('@') ? ig1Name : `@${ig1Name}`;

    const ig2Link = byId('footerInstagram2');
    const ig2Label = byId('footerInstagramLabel2');
    const ig2Url = settings.instagram_url_2 || 'https://instagram.com/demo-boutique-studio';
    const ig2Name = settings.instagram_label_2 || 'Demo Studio';
    if (ig2Link) ig2Link.href = ig2Url;
    if (ig2Label) ig2Label.textContent = ig2Name.startsWith('@') ? ig2Name : `@${ig2Name}`;

    // Size chart image
    const sizeChartImg = byId('sizeChartImg');
    if (sizeChartImg && settings.size_chart_image_key) {
      sizeChartImg.src = typeof imageUrl === 'function' ? imageUrl(settings.size_chart_image_key) : '/images/size-chart.jpeg';
    }

    const heroImage = byId('heroImage');
    if (heroImage) {
      const key =
        typeof settings.hero_image_key === 'string' && settings.hero_image_key.trim()
          ? settings.hero_image_key.trim()
          : 'logo.png';

      const src =
        key && typeof imageUrl === 'function'
          ? imageUrl(key)
          : '/logo.png';

      setImageSrc(heroImage, src);

      if (typeof settings.brand_name === 'string' && settings.brand_name.trim()) {
        heroImage.alt = settings.brand_name.trim();
      }
    }
  }

  function renderCategories(categories) {
    const grid = byId('categoryGrid');
    if (!grid) return;

    if (!Array.isArray(categories)) {
      return;
    }

    const validCategories = categories.filter(function (category) {
      return (
        category &&
        typeof category.name === 'string' &&
        category.name.trim() &&
        typeof category.slug === 'string' &&
        category.slug.trim()
      );
    });

    if (validCategories.length === 0) {
      grid.innerHTML =
        '<p class="col-span-full text-center text-sm text-ink/60">No categories are available yet.</p>';
      return;
    }

    grid.innerHTML = validCategories
      .map(function (category) {
        const name = escapeHtml(category.name.trim());
        const slug = encodeURIComponent(category.slug.trim());
        const rawImages = Array.isArray(category.images) && category.images.length > 0
          ? category.images.map(imageUrl)
          : (category.image_key ? [imageUrl(category.image_key)] : []);
        const primaryImg = rawImages[0] || (category.image_key && typeof imageUrl === 'function' ? imageUrl(category.image_key) : '');
        const imagesJson = escapeHtml(JSON.stringify(rawImages));

        return `
          <a href="/category.html?slug=${slug}"
             class="card-slideshow group block text-center"
             data-images='${imagesJson}'>
            <div class="relative rounded-2xl overflow-hidden bg-blush/30 aspect-[3/4] shadow-sm hover:shadow-md transition">
              ${primaryImg ? `<img src="${primaryImg}" alt="${name}" class="slideshow-img w-full h-full object-cover transition-all duration-300 group-hover:scale-105" loading="lazy" onerror="this.style.display='none'">` : ''}
              ${rawImages.length > 1 ? `
                <div class="slideshow-dots absolute top-3 right-3 flex items-center gap-1 bg-black/40 backdrop-blur-sm px-2 py-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none z-20">
                  ${rawImages.map((_, i) => `<span class="slideshow-dot w-1.5 h-1.5 rounded-full transition-all duration-300 ${i === 0 ? 'bg-white scale-125' : 'bg-white/50'}"></span>`).join('')}
                </div>
              ` : ''}
            </div>
            <p class="mt-3 font-serif text-base sm:text-lg text-ink transition-colors duration-200 group-hover:font-bold group-hover:text-accent">${name}</p>
          </a>
        `;
      })
      .join('');

    if (typeof window.initHoverSlideshow === 'function') {
      window.initHoverSlideshow(grid);
    }
  }

  // ---------------------------------------------------------------------------
  // Reviews Logic
  // ---------------------------------------------------------------------------

  function renderReviewCard(r) {
    const name = escapeHtml(r.reviewer_name);
    const comment = escapeHtml(r.comment);
    const stars = renderStars(r.rating);
    const isVerified = Boolean(r.is_verified);
    const dateStr = r.created_at
      ? new Date(r.created_at).toLocaleDateString('en-IN', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      : 'Recent';

    const mediaHtml =
      Array.isArray(r.media) && r.media.length > 0
        ? `
        <div class="flex flex-wrap gap-2 pt-2">
          ${r.media
            .map((item) => {
              if (item.media_type === 'video') {
                return `
                <div class="w-full rounded-xl overflow-hidden bg-black/5 border border-beige/60">
                  <video src="${item.url}" controls class="w-full max-h-48 object-cover rounded-xl" preload="metadata"></video>
                </div>
              `;
              }
              return `
              <button type="button" onclick="window.openReviewLightbox('${item.url}')"
                      class="relative w-16 h-20 rounded-xl overflow-hidden border border-beige hover:border-accent group shrink-0 transition" title="Click to view full photo">
                <img src="${item.url}" alt="Review photo" class="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                <span class="absolute inset-0 bg-black/10 group-hover:bg-transparent transition"></span>
              </button>
            `;
            })
            .join('')}
        </div>
      `
        : '';

    return `
      <div class="bg-white/80 backdrop-blur rounded-2xl p-6 border border-beige shadow-sm flex flex-col justify-between">
        <div class="space-y-3">
          <div class="flex items-center justify-between">
            <div class="text-accent text-sm tracking-widest">${stars}</div>
            <span class="text-[11px] text-ink/50">${dateStr}</span>
          </div>
          <p class="text-xs md:text-sm text-ink/80 leading-relaxed">${comment}</p>
          ${mediaHtml}
        </div>
        <div class="pt-4 border-t border-beige/60 mt-4 flex items-center justify-between">
          <span class="font-serif text-sm font-semibold text-ink">${name}</span>
          ${
            isVerified
              ? `<span class="inline-flex items-center gap-1 text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-200/80 px-2 py-0.5 rounded-full font-medium">
                  <svg class="w-3 h-3 text-emerald-600" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/></svg>
                  Verified Buyer
                </span>`
              : ''
          }
        </div>
      </div>
    `;
  }

  async function loadReviews() {
    const listEl = byId('reviewsList');
    if (!listEl) return;

    try {
      const res = await api('/api/reviews');
      if (!res || !Array.isArray(res.reviews)) return;

      const avgEl = byId('reviewsAverageRating');
      if (avgEl) avgEl.textContent = `★ ${Number(res.average_rating || 5).toFixed(1)}`;

      const countEl = byId('reviewsTotalCount');
      if (countEl) {
        const c = res.total_count || res.reviews.length;
        countEl.textContent = `Based on ${c} ${c === 1 ? 'review' : 'reviews'}`;
      }

      if (res.reviews.length === 0) {
        listEl.innerHTML =
          '<p class="col-span-full text-center text-xs text-ink/60 py-8">Be the first to leave a review!</p>';
        return;
      }

      listEl.innerHTML = res.reviews.map(renderReviewCard).join('');
    } catch (err) {
      console.warn('[reviews] Load failed:', err);
    }
  }

  function initReviewsForm() {
    const toggleBtn = byId('toggleReviewFormBtn');
    const container = byId('reviewFormContainer');
    const cancelBtn = byId('cancelReviewBtn');
    const form = byId('publicReviewForm');
    const starPicker = byId('starPicker');
    const ratingInput = byId('rev_rating');
    const statusEl = byId('reviewFormStatus');

    if (toggleBtn && container) {
      toggleBtn.addEventListener('click', function () {
        const isHidden = container.classList.contains('hidden');
        if (isHidden) {
          container.classList.remove('hidden');
          toggleBtn.textContent = '✕ Close Form';
        } else {
          container.classList.add('hidden');
          toggleBtn.textContent = '+ Write a Review';
        }
      });
    }

    if (cancelBtn && container && toggleBtn) {
      cancelBtn.addEventListener('click', function () {
        container.classList.add('hidden');
        toggleBtn.textContent = '+ Write a Review';
      });
    }

    if (starPicker && ratingInput) {
      const stars = starPicker.querySelectorAll('.star-btn');
      function updateStarHighlight(val) {
        stars.forEach(function (btn) {
          const r = parseInt(btn.getAttribute('data-rating'), 10);
          if (r <= val) {
            btn.className = 'star-btn hover:text-accent transition text-accent';
          } else {
            btn.className = 'star-btn hover:text-accent transition text-beige';
          }
        });
      }

      stars.forEach(function (btn) {
        btn.addEventListener('click', function () {
          const r = parseInt(this.getAttribute('data-rating'), 10) || 5;
          ratingInput.value = String(r);
          updateStarHighlight(r);
        });
      });
    }

    let attachedReviewMedia = [];
    const mediaFileInput = byId('rev_mediaUploadInput');
    const mediaThumbnails = byId('rev_mediaThumbnails');
    const uploadStatus = byId('rev_uploadStatus');

    function renderAttachedMediaThumbnails() {
      if (!mediaThumbnails) return;
      if (!attachedReviewMedia.length) {
        mediaThumbnails.innerHTML = '<span class="text-[11px] text-ink/40 p-1">No media attached</span>';
        return;
      }

      mediaThumbnails.innerHTML = attachedReviewMedia
        .map((m, idx) => {
          return `
          <div class="relative w-12 h-14 rounded-xl overflow-hidden border border-beige bg-blush/20 shrink-0">
            ${
              m.media_type === 'video'
                ? `<div class="w-full h-full bg-ink/90 flex flex-col items-center justify-center text-white text-[9px]"><span class="text-xs">▶</span><span>Video</span></div>`
                : `<img src="${m.url}" alt="Uploaded photo" class="w-full h-full object-cover">`
            }
            <button type="button" onclick="window.removeHomeReviewMedia(${idx})"
                    class="absolute top-0.5 right-0.5 w-4 h-4 bg-red-600 hover:bg-red-700 text-white rounded-full flex items-center justify-center text-[10px] leading-none shadow">&times;</button>
          </div>
        `;
        })
        .join('');
    }

    window.removeHomeReviewMedia = function (idx) {
      attachedReviewMedia.splice(idx, 1);
      renderAttachedMediaThumbnails();
    };

    mediaFileInput?.addEventListener('change', async function (e) {
      const file = e.target.files?.[0];
      if (!file) return;

      if (attachedReviewMedia.length >= 3) {
        if (uploadStatus) uploadStatus.textContent = 'Maximum 3 files allowed.';
        return;
      }

      if (uploadStatus) uploadStatus.textContent = 'Uploading media...';

      const formData = new FormData();
      formData.append('file', file);

      try {
        const res = await fetch('/api/reviews/upload', {
          method: 'POST',
          body: formData,
        });
        const data = await res.json().catch(() => null);

        if (res.ok && data?.ok && data.key) {
          attachedReviewMedia.push({
            key: data.key,
            url: data.url,
            media_type: data.media_type,
          });
          if (uploadStatus) uploadStatus.textContent = 'Uploaded successfully!';
          renderAttachedMediaThumbnails();
        } else {
          if (uploadStatus) uploadStatus.textContent = data?.error || 'Upload failed.';
        }
      } catch {
        if (uploadStatus) uploadStatus.textContent = 'Network error during upload.';
      } finally {
        mediaFileInput.value = '';
      }
    });

    if (form) {
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        const name = (byId('rev_name')?.value || '').trim();
        const rating = parseInt(ratingInput?.value || '5', 10);
        const comment = (byId('rev_comment')?.value || '').trim();
        const orderRef = (byId('rev_orderRef')?.value || '').trim();
        const submitBtn = byId('submitReviewBtn');

        if (!name || name.length < 2) {
          showFormStatus('Please enter your name (at least 2 characters).', 'error');
          return;
        }
        if (!comment || comment.length < 5) {
          showFormStatus('Please enter a review of at least 5 characters.', 'error');
          return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Posting...';

        try {
          const res = await api('/api/reviews', {
            method: 'POST',
            body: JSON.stringify({
              reviewer_name: name,
              rating,
              comment,
              order_ref: orderRef || undefined,
              media_keys: attachedReviewMedia.map((m) => m.key),
            }),
          });

          if (res && res.ok && res.review) {
            showFormStatus('Thank you! Your review has been posted.', 'success');
            form.reset();
            ratingInput.value = '5';
            attachedReviewMedia = [];
            renderAttachedMediaThumbnails();
            const stars = starPicker?.querySelectorAll('.star-btn');
            stars?.forEach(s => s.className = 'star-btn hover:text-accent transition text-accent');

            // Prepend new review card to list
            const listEl = byId('reviewsList');
            if (listEl) {
              const emptyMsg = listEl.querySelector('p');
              if (emptyMsg) emptyMsg.remove();
              listEl.insertAdjacentHTML('afterbegin', renderReviewCard(res.review));
            }

            setTimeout(function () {
              container.classList.add('hidden');
              if (toggleBtn) toggleBtn.textContent = '+ Write a Review';
              if (statusEl) statusEl.className = 'hidden';
            }, 2500);
          } else {
            showFormStatus(res?.error || 'Could not post review. Please try again.', 'error');
          }
        } catch (err) {
          showFormStatus('Failed to post review. Please try again shortly.', 'error');
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Post Review';
        }
      });
    }

    function showFormStatus(msg, type) {
      if (!statusEl) return;
      statusEl.className = type === 'error'
        ? 'p-3 rounded-xl text-xs font-medium bg-red-50 text-red-800 border border-red-200'
        : 'p-3 rounded-xl text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200';
      statusEl.textContent = msg;
    }
  }

  async function loadSettings() {
    try {
      if (typeof api !== 'function') throw new Error('api.js did not load');
      const settings = await api('/api/settings');
      applySettings(settings);
    } catch (error) {
      console.error('[home] Could not load settings:', error);
    }
  }

  async function loadCategories() {
    try {
      if (typeof api !== 'function') throw new Error('api.js did not load');
      const categories = await api('/api/categories');
      renderCategories(categories);
    } catch (error) {
      console.error('[home] Could not load categories:', error);
    }
  }

  function initLightbox() {
    window.openReviewLightbox = function (url) {
      const modal = byId('mediaLightboxModal');
      const img = byId('lightboxImg');
      if (!modal || !img) return;
      img.src = url;
      modal.classList.remove('hidden');
    };

    const closeBtn = byId('closeLightboxBtn');
    const modal = byId('mediaLightboxModal');
    if (closeBtn && modal) {
      closeBtn.addEventListener('click', function () {
        modal.classList.add('hidden');
      });
      modal.addEventListener('click', function (e) {
        if (e.target === modal) {
          modal.classList.add('hidden');
        }
      });
    }
  }

  function initIntroPopup() {
    if (sessionStorage.getItem('ptp_intro_seen')) return;

    const modal = byId('introTaglineModal');
    const box = byId('introTaglineBox');
    const closeBtn = byId('closeIntroTaglineBtn');
    const dismissBtn = byId('dismissIntroBtn');
    if (!modal) return;

    modal.classList.remove('hidden');
    requestAnimationFrame(function () {
      if (box) box.classList.remove('scale-95');
    });

    let autoTimer = setTimeout(dismissIntro, 3000);

    function dismissIntro() {
      if (autoTimer) {
        clearTimeout(autoTimer);
        autoTimer = null;
      }
      sessionStorage.setItem('ptp_intro_seen', '1');
      if (box) box.classList.add('scale-95');
      modal.classList.add('opacity-0');
      setTimeout(function () {
        modal.classList.add('hidden');
        modal.classList.remove('opacity-0');
      }, 300);
    }

    if (closeBtn) closeBtn.addEventListener('click', dismissIntro);
    if (dismissBtn) dismissBtn.addEventListener('click', dismissIntro);
    modal.addEventListener('click', function (e) {
      if (e.target === modal) dismissIntro();
    });
  }

  async function initHome() {
    initLightbox();
    initReviewsForm();
    initIntroPopup();
    if (typeof window.initGlobalSearch === 'function') {
      window.initGlobalSearch('#globalSearchInput', '#globalSearchDropdown');
    }
    await Promise.allSettled([loadSettings(), loadCategories(), loadReviews()]);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHome);
  } else {
    initHome();
  }
})();
