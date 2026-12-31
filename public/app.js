const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

const visitorId = (() => {
  try {
    let id = localStorage.getItem('tp_visitor');
    if (!id) {
      id = `v-${crypto.randomUUID()}`;
      localStorage.setItem('tp_visitor', id);
    }
    return id;
  } catch {
    return `v-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
})();

let isAdmin = false;
let tickerPaused = false;
let marketTimer = null;
let feedTimer = null;
let materialsTimer = null;

const esc = value =>
  String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);

const toast = message => {
  const element = $('#toast');
  if (!element) return;
  element.textContent = message;
  element.classList.add('show');
  window.setTimeout(() => element.classList.remove('show'), 2600);
};

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options
  });

  const contentType = response.headers.get('content-type') || '';
  let data;
  if (contentType.includes('application/json')) {
    data = await response.json();
  } else {
    const text = await response.text();
    data = text ? { error: text.slice(0, 300) } : {};
  }

  if (!response.ok) {
    throw new Error(data?.error || data?.message || `Permintaan gagal (${response.status})`);
  }
  return data;
}

function openModal(id) {
  const element = document.getElementById(id);
  if (element) element.classList.remove('hidden');
}

function closeModal(id) {
  const element = document.getElementById(id);
  if (element) element.classList.add('hidden');

  if (id === 'pdfModal') {
    const frame = $('#pdfFrame');
    if (frame) frame.src = 'about:blank';
  }
}

$$('[data-close]').forEach(button => {
  button.addEventListener('click', () => closeModal(button.dataset.close));
});

$$('.modal').forEach(modal => {
  modal.addEventListener('click', event => {
    if (event.target === modal) closeModal(modal.id);
  });
});

$('#loginOpen')?.addEventListener('click', () => {
  openModal(isAdmin ? 'adminPanel' : 'adminModal');
});

$('#menuToggle')?.addEventListener('click', () => {
  $('#mainNav')?.classList.toggle('open');
});

$$('#mainNav a').forEach(link => {
  link.addEventListener('click', () => $('#mainNav')?.classList.remove('open'));
});

$('#themeToggle')?.addEventListener('click', () => {
  document.body.classList.toggle('light');
});

const yearElement = $('#year');
if (yearElement) yearElement.textContent = new Date().getFullYear();

/* -------------------- LOGIN ADMIN -------------------- */

const loginForm = $('#loginForm');

loginForm?.addEventListener('submit', async event => {
  event.preventDefault();

  const errorElement = $('#loginError');
  if (errorElement) errorElement.textContent = '';

  const credentials = Object.fromEntries(new FormData(loginForm));

  try {
    await api('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials)
    });

    isAdmin = true;
    loginForm.reset();
    closeModal('adminModal');
    openModal('adminPanel');

    await Promise.allSettled([loadFeed(), loadMaterials(), loadSocial()]);
    toast('Login admin berhasil');
  } catch (error) {
    if (errorElement) errorElement.textContent = error.message;
  }
});

async function checkAdminSession() {
  try {
    const session = await api('/api/session');
    isAdmin = session.admin === true;
  } catch (error) {
    console.error('Gagal memeriksa sesi admin:', error);
    isAdmin = false;
  }
}

$('#logoutBtn')?.addEventListener('click', async () => {
  try {
    await api('/api/admin/logout', { method: 'POST' });
    isAdmin = false;
    closeModal('adminPanel');
    await Promise.allSettled([loadFeed(), loadMaterials()]);
    toast('Anda telah keluar');
  } catch (error) {
    toast(error.message);
  }
});

/* -------------------- TAB ADMIN -------------------- */

$$('.admin-tabs [data-tab]').forEach(button => {
  button.addEventListener('click', () => {
    $$('.admin-tabs [data-tab]').forEach(tab => {
      tab.classList.toggle('active', tab === button);
    });

    $$('.tab-content').forEach(tab => {
      tab.classList.toggle('hidden', tab.id !== button.dataset.tab);
    });

    if (button.dataset.tab === 'socialTab') loadSocial();
  });
});

/* -------------------- KALKULATOR -------------------- */

const tradingCalculator = $('#tradingCalculator');

if (tradingCalculator && typeof calculateTradePlan === 'function') {
  const calculatorFields = {
    balance: $('#accountBalance'),
    riskPercent: $('#accountRisk'),
    stopLossPips: $('#stopLossPips'),
    pipValuePerLot: $('#pipValue'),
    riskReward: $('#riskReward')
  };

  const formatAmount = value => {
    const currency = $('#accountCurrency')?.value || 'USD';
    return `${value.toLocaleString('id-ID', { maximumFractionDigits: 2 })} ${currency}`;
  };

  const updateTradingCalculator = () => {
    try {
      const values = Object.fromEntries(
        Object.entries(calculatorFields).map(([key, input]) => [
          key,
          input ? input.valueAsNumber : NaN
        ])
      );

      const plan = calculateTradePlan(values);

      $('#riskBudget').textContent = formatAmount(plan.riskBudget);
      $('#positionLots').textContent = plan.lots.toFixed(2);
      $('#actualRisk').textContent = formatAmount(plan.actualRisk);
      $('#takeProfitPips').textContent =
        `${plan.targetPips.toLocaleString('id-ID', { maximumFractionDigits: 2 })} pip`;
      $('#targetReward').textContent = formatAmount(plan.targetReward);
      $('#calculatorError').textContent = plan.belowMinimumLot
        ? 'Lot hasil di bawah minimum 0,01; cek minimum lot broker Anda.'
        : '';
    } catch (error) {
      ['#riskBudget', '#positionLots', '#actualRisk', '#takeProfitPips', '#targetReward']
        .forEach(selector => {
          const element = $(selector);
          if (element) element.textContent = '—';
        });

      const errorElement = $('#calculatorError');
      if (errorElement) errorElement.textContent = error.message;
    }
  };

  tradingCalculator.addEventListener('input', updateTradingCalculator);
  tradingCalculator.addEventListener('change', updateTradingCalculator);
  updateTradingCalculator();
}

/* -------------------- MARKET & TICKER -------------------- */

async function loadMarket() {
  const status = $('#marketStatus');
  const marketList = $('#marketList');
  const tickerTrack = $('#tickerTrack');

  try {
    const data = await api('/api/market');
    const items = Array.isArray(data.items) ? data.items : [];

    if (status) {
      status.textContent = data.live
        ? (data.message ? '● DATA PARSIAL' : '● LIVE DATA')
        : (data.message || '● DATA BELUM TERHUBUNG');
      status.style.color = data.live ? 'var(--green)' : '#f2c96c';
    }

    if (marketList) {
      marketList.innerHTML = items.length
        ? items.map(item => `
          <div class="market-row">
            <div>
              <strong>${esc(item.symbol)}</strong><br>
              <small>${esc(item.name || 'Market instrument')}</small>
            </div>
            <strong>${esc(item.price ?? '—')}</strong>
            <span class="market-change ${item.direction === 'down' ? 'down' : item.direction === 'up' ? 'up' : ''}">
              ${esc(item.change || '—')}
            </span>
          </div>
        `).join('')
        : '<div class="empty">Data market belum tersedia.</div>';
    }

    if (tickerTrack) {
      const repeated = [...items, ...items];
      tickerTrack.innerHTML = repeated.length
        ? repeated.map(item => `
          <span class="ticker-item">
            <b>${esc(item.symbol)}</b>
            ${esc(item.price ?? '—')}
            <strong class="${item.direction === 'down' ? 'down' : item.direction === 'up' ? 'up' : ''}">
              ${esc(item.change || '')}
            </strong>
          </span>
        `).join('')
        : '<span>Data market belum tersedia</span>';

      tickerTrack.classList.toggle('paused', tickerPaused);
    }
  } catch (error) {
    console.error('Gagal memuat market:', error);
    if (status) {
      status.textContent = '● KONEKSI GAGAL';
      status.style.color = '#f2c96c';
    }
    if (marketList) marketList.innerHTML =
      '<div class="empty">Data market belum dapat dimuat. Coba muat ulang halaman.</div>';
    if (tickerTrack) tickerTrack.textContent = 'Data market tidak tersedia';
  }
}

$('#tickerPause')?.addEventListener('click', () => {
  tickerPaused = !tickerPaused;
  $('#tickerTrack')?.classList.toggle('paused', tickerPaused);
  const button = $('#tickerPause');
  if (button) button.textContent = tickerPaused ? '▶' : 'Ⅱ';
});

/* -------------------- MATERI PDF -------------------- */

async function loadMaterials() {
  const container = $('#materials');
  if (!container) return;

  try {
    const result = await api('/api/materials');
    const items = Array.isArray(result) ? result : [];

    container.innerHTML = items.length
      ? items.map(material => `
        <article class="material-card">
          <span class="pdf-icon">▤ PDF</span>
          <span class="material-meta">
            ${esc(material.category || 'Trading')} · ${esc(String(material.access || 'public').toUpperCase())}
          </span>
          <h3>${esc(material.title)}</h3>
          <p>${esc(material.description || 'Materi pembelajaran TRADER KAMPUNG.')}</p>
          <button type="button" class="btn small"
            data-pdf="${esc(material.url)}"
            data-title="${esc(material.title)}">Baca di Web →</button>
          ${isAdmin ? `<button type="button" class="text-link" data-delete-material="${esc(material.id)}">Hapus materi</button>` : ''}
        </article>
      `).join('')
      : `<div class="empty">Belum ada materi PDF.
        Admin dapat mengunggah materi melalui dashboard.</div>`;

    $$('[data-pdf]').forEach(button => {
      button.addEventListener('click', () => {
        const frame = $('#pdfFrame');
        const url = button.dataset.pdf;

        if (!frame || !url) {
          toast('Alamat PDF tidak tersedia');
          return;
        }

        $('#pdfTitle').textContent = button.dataset.title || 'Materi PDF';
        frame.src = `${url}#toolbar=1&navpanes=0`;
        openModal('pdfModal');
      });
    });

    $$('[data-delete-material]').forEach(button => {
      button.addEventListener('click', async () => {
        if (!confirm('Hapus materi ini?')) return;

        try {
          await api(`/api/materials/${encodeURIComponent(button.dataset.deleteMaterial)}`, {
            method: 'DELETE'
          });
          toast('Materi dihapus');
          await loadMaterials();
        } catch (error) {
          toast(error.message);
        }
      });
    });
  } catch (error) {
    console.error('Gagal memuat materi PDF:', error);
    container.innerHTML =
      '<div class="empty">Materi belum dapat dimuat. Periksa koneksi server dan Supabase.</div>';
  }
}

/* -------------------- FORM UPLOAD PDF -------------------- */

const pdfForm = $('#pdfForm');

pdfForm?.addEventListener('submit', async event => {
  event.preventDefault();

  const errorElement = $('#pdfError');
  if (errorElement) errorElement.textContent = '';

  const submitButton = pdfForm.querySelector('button[type="submit"], button:not([type])');
  if (submitButton) submitButton.disabled = true;

  try {
    const fileInput = pdfForm.elements.namedItem('pdf');
    if (!fileInput?.files?.length) throw new Error('Pilih file PDF terlebih dahulu.');

    const file = fileInput.files[0];
    if (file.type !== 'application/pdf') throw new Error('File harus berformat PDF.');
    if (file.size > 15 * 1024 * 1024) throw new Error('Ukuran PDF maksimal 15 MB.');

    await api('/api/materials', {
      method: 'POST',
      body: new FormData(pdfForm)
    });

    pdfForm.reset();
    toast('Materi PDF berhasil diunggah');
    await loadMaterials();
  } catch (error) {
    if (errorElement) errorElement.textContent = error.message;
    else toast(error.message);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
});

/* -------------------- KOMENTAR & TRADING FEED -------------------- */

function commentHtml(comment, allComments) {
  const replies = allComments.filter(item => item.parent_id === comment.id);
  const rawDate = String(comment.created_at || '');
  const normalizedDate = rawDate.includes('T') ? rawDate : rawDate.replace(' ', 'T');
  const safeDate = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalizedDate)
    ? normalizedDate
    : `${normalizedDate}Z`;
  const parsedDate = rawDate ? new Date(safeDate) : null;
  const dateValue = parsedDate && !Number.isNaN(parsedDate.getTime())
    ? parsedDate.toLocaleString('id-ID')
    : '';

  return `
    <div class="comment ${comment.is_admin ? 'admin-reply' : ''}">
      <strong>${esc(comment.name)}
        ${comment.is_admin ? '<span class="admin-label">ADMIN</span>' : ''}
      </strong>
      <p>${esc(comment.body)}</p>
      <small>${esc(dateValue)}
        ${isAdmin ? ` · <button type="button" data-del-comment="${esc(comment.id)}" class="inline-action">Hapus</button>` : ''}
      </small>
      ${replies.map(reply => commentHtml(reply, allComments)).join('')}
    </div>
  `;
}

async function loadFeed() {
  const container = $('#feedList');
  if (!container) return;

  try {
    const result = await api('/api/posts');
    const posts = Array.isArray(result) ? result : [];

    container.innerHTML = posts.length
      ? posts.map(post => {
        const comments = Array.isArray(post.comments) ? post.comments : [];
        const topComments = comments.filter(comment => !comment.parent_id);

        return `
          <article class="feed-card">
            <div class="feed-card-head">
              <div class="avatar">TK</div>
              <div>
                <strong>Admin TRADER KAMPUNG <span class="admin-label">ADMIN</span></strong>
                <small>Analisa Trading · ${esc(post.created_at || '')} ${post.pinned ? '· 📌 Disematkan' : ''}</small>
              </div>
              ${isAdmin ? `<button type="button" class="ticker-pause" data-del-post="${esc(post.id)}">Hapus</button>` : ''}
            </div>
            <div class="feed-body">
              <h3>${esc(post.title)}</h3>
              <p>${esc(post.body)}</p>
              ${post.image ? `<img class="feed-image" src="${esc(post.image)}" alt="Gambar analisa ${esc(post.title)}" loading="lazy">` : ''}
            </div>
            <div class="feed-actions">
              <button type="button" data-like="${esc(post.id)}">👍 Suka · ${Number(post.likes) || 0}</button>
              <button type="button" data-focus-comments="${esc(post.id)}">▢ Komentar · ${comments.length}</button>
              <button type="button" data-share="${esc(post.id)}">↗ Bagikan</button>
            </div>
            <div class="comments" id="comments-${esc(post.id)}">
              ${topComments.map(comment => commentHtml(comment, comments)).join('') ||
                '<small class="muted">Belum ada komentar. Jadilah yang pertama berdiskusi.</small>'}
              <form class="comment-form" data-comment-form="${esc(post.id)}">
                <input name="name" maxlength="60" placeholder="Nama Anda (opsional)" aria-label="Nama Anda">
                <input name="body" maxlength="1500" required placeholder="Tulis komentar atau masukan…" aria-label="Komentar">
                <button type="submit">Kirim</button>
              </form>
            </div>
          </article>
        `;
      }).join('')
      : '<div class="empty">Belum ada analisa yang dipublikasikan.</div>';

    $$('[data-like]').forEach(button => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          const result = await api(`/api/posts/${encodeURIComponent(button.dataset.like)}/like`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ visitorId })
          });
          button.textContent = `${result.liked ? '👍 Disukai' : '👍 Suka'} · ${result.likes}`;
        } catch (error) {
          toast(error.message);
        } finally {
          button.disabled = false;
        }
      });
    });

    $$('[data-focus-comments]').forEach(button => {
      button.addEventListener('click', () => {
        $(`#comments-${CSS.escape(button.dataset.focusComments)}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    $$('[data-share]').forEach(button => {
      button.addEventListener('click', async () => {
        const shareUrl = `${location.origin}${location.pathname}#feed`;
        try {
          if (navigator.share) {
            await navigator.share({ title: 'TRADER KAMPUNG', url: shareUrl });
          } else {
            await navigator.clipboard.writeText(shareUrl);
            toast('Link feed disalin');
          }
        } catch (error) {
          if (error.name !== 'AbortError') toast('Tidak dapat membagikan link.');
        }
      });
    });

    $$('[data-comment-form]').forEach(form => {
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const formData = new FormData(form);
        const submitButton = form.querySelector('button');
        if (submitButton) submitButton.disabled = true;

        try {
          await api(`/api/posts/${encodeURIComponent(form.dataset.commentForm)}/comments`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: formData.get('name') || 'Pengunjung',
              body: formData.get('body')
            })
          });
          toast('Komentar terkirim');
          await loadFeed();
        } catch (error) {
          toast(error.message);
        } finally {
          if (submitButton) submitButton.disabled = false;
        }
      });
    });

    $$('[data-del-comment]').forEach(button => {
      button.addEventListener('click', async () => {
        if (!confirm('Hapus komentar ini?')) return;
        try {
          await api(`/api/comments/${encodeURIComponent(button.dataset.delComment)}`, {
            method: 'DELETE'
          });
          toast('Komentar dihapus');
          await loadFeed();
        } catch (error) {
          toast(error.message);
        }
      });
    });

    $$('[data-del-post]').forEach(button => {
      button.addEventListener('click', async () => {
        if (!confirm('Hapus posting analisa ini?')) return;
        try {
          await api(`/api/posts/${encodeURIComponent(button.dataset.delPost)}`, {
            method: 'DELETE'
          });
          toast('Posting dihapus');
          await loadFeed();
        } catch (error) {
          toast(error.message);
        }
      });
    });
  } catch (error) {
    console.error('Gagal memuat Trading Feed:', error);
    container.innerHTML =
      '<div class="empty">Trading Feed belum dapat dimuat. Periksa koneksi server dan Supabase.</div>';
  }
}

/* -------------------- FORM POSTING ANALISA -------------------- */

const postForm = $('#postForm');

postForm?.addEventListener('submit', async event => {
  event.preventDefault();

  const errorElement = $('#postError');
  if (errorElement) errorElement.textContent = '';

  const submitButton = postForm.querySelector('button[type="submit"], button:not([type])');
  if (submitButton) submitButton.disabled = true;

  try {
    const title = String(postForm.elements.namedItem('title')?.value || '').trim();
    const body = String(postForm.elements.namedItem('body')?.value || '').trim();
    const imageInput = postForm.elements.namedItem('image');

    if (!title || !body) throw new Error('Judul dan penjelasan analisa wajib diisi.');

    if (imageInput?.files?.length) {
      const file = imageInput.files[0];
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        throw new Error('Gambar harus JPG, PNG, atau WEBP.');
      }
      if (file.size > 15 * 1024 * 1024) {
        throw new Error('Ukuran gambar maksimal 15 MB.');
      }
    }

    await api('/api/posts', {
      method: 'POST',
      body: new FormData(postForm)
    });

    postForm.reset();
    toast('Analisa berhasil dipublikasikan');
    await loadFeed();
  } catch (error) {
    if (errorElement) errorElement.textContent = error.message;
    else toast(error.message);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
});

/* -------------------- SOSIAL MEDIA -------------------- */

async function loadSocial() {
  const container = $('#socialLinks');
  if (!container) return;

  const names = {
    telegram: 'Telegram',
    whatsapp: 'WhatsApp',
    youtube: 'YouTube',
    instagram: 'Instagram',
    facebook: 'Facebook',
    x: 'X'
  };

  const icons = {
  telegram: '<i class="bi bi-telegram"></i>',
  whatsapp: '<i class="bi bi-whatsapp"></i>',
  youtube: '<i class="bi bi-youtube"></i>',
  instagram: '<i class="bi bi-instagram"></i>',
  facebook: '<i class="bi bi-facebook"></i>',
  x: '<i class="bi bi-twitter-x"></i>'
};

  let settings = {};

  try {
    settings = await api('/api/settings');
  } catch (error) {
    console.error('Gagal mengambil sosial media:', error);
  }

  const socialForm = $('#socialForm');
  if (socialForm) {
    Object.keys(names).forEach(key => {
      const input = socialForm.elements.namedItem(key);
      if (input && document.activeElement !== input) {
        input.value = settings[key] || '';
      }
    });
  }

  const activeLinks = Object.keys(names).filter(key => {
    const value = String(settings[key] || '').trim();
    return value && /^https?:\/\//i.test(value);
  });

  container.innerHTML = activeLinks.length
    ? activeLinks.map(key => `
      <button type="button" data-social="${key}"
        aria-label="${names[key]}" title="${names[key]}">${icons[key]}</button>
    `).join('')
    : '';

  container.querySelectorAll('[data-social]').forEach(button => {
    button.addEventListener('click', () => {
      const key = button.dataset.social;
      const url = String(settings[key] || '').trim();

      try {
        const parsed = new URL(url);
        if (!['https:', 'http:'].includes(parsed.protocol)) {
          toast('Link sosial media tidak valid.');
          return;
        }
        window.open(parsed.href, '_blank', 'noopener,noreferrer');
      } catch {
        toast('Link sosial media tidak valid.');
      }
    });
  });
}

const socialForm = $('#socialForm');

socialForm?.addEventListener('submit', async event => {
  event.preventDefault();

  const errorElement = $('#socialError');
  if (errorElement) errorElement.textContent = '';

  const values = Object.fromEntries(
    ['telegram', 'whatsapp', 'youtube', 'instagram', 'facebook', 'x'].map(key => [
      key,
      String(socialForm.elements.namedItem(key)?.value || '').trim()
    ])
  );

  try {
    await api('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values)
    });
    toast('Link sosial media berhasil disimpan');
    await loadSocial();
  } catch (error) {
    if (errorElement) errorElement.textContent = error.message;
    else toast(error.message);
  }
});

/* -------------------- MULAI APLIKASI -------------------- */

async function initializeApp() {
  await checkAdminSession();

  await Promise.allSettled([
    loadMarket(),
    loadMaterials(),
    loadFeed(),
    loadSocial()
  ]);

  // Perbarui data market berkala tanpa mengubah tampilan halaman.
  marketTimer = window.setInterval(loadMarket, 60_000);

  // Perbarui feed dan daftar PDF berkala agar perubahan admin terlihat.
  feedTimer = window.setInterval(loadFeed, 90_000);
  materialsTimer = window.setInterval(loadMaterials, 120_000);
}

initializeApp();

var BROKERS = [
  {
    code: 'EX',
    name: 'Exness',
    reg: 'Regulasi Global',
    desc: 'Eksekusi cepat untuk akun standar maupun raw spread.',
    spread: 'Mulai 0.0 pip',
    officialUrl: 'https://one.toexness.com/a/0qf74s1qsr'
  },
  {
    code: 'XM',
    name: 'XM Global',
    reg: 'Regulasi Global',
    desc: 'Pilihan akun micro dan edukasi trading untuk pemula.',
    spread: 'Mulai 0.6 pip',
    officialUrl: 'https://www.xm.com/'
  },
  {
    code: 'IC',
    name: 'IC Markets',
    reg: 'Regulasi Global',
    desc: 'Likuiditas dalam dan spread kompetitif untuk pair utama.',
    spread: 'Mulai 0.0 pip',
    officialUrl: 'https://www.icmarkets.com/'
  },
    {
    code: 'HFM',
    name: 'HFM',
    reg: 'Regulasi Global',
    desc: 'Pilihan tipe akun fleksibel untuk trading forex, emas, dan indeks.',
    spread: 'Mulai 0.0 pip',
    officialUrl: 'https://www.hfmtrade-ind.com/int/?refid=348320&acid=n1d359x9sv'
}
];

function isSafeHttpsUrl(url) {
  return typeof url === 'string' && url.indexOf('https://') === 0;
}

function renderBrokers() {
  var container = document.getElementById('broker-list');
  if (!container) return;

  var html = '';
  for (var i = 0; i < BROKERS.length; i++) {
    var b = BROKERS[i];
    if (!isSafeHttpsUrl(b.officialUrl)) continue;

    html += '<article class="broker-card">' +
      '<div class="broker-head">' +
        '<div class="broker-head-left">' +
          '<div class="broker-logo">' + b.code + '</div>' +
          '<div>' +
            '<h3>' + b.name + '</h3>' +
            '<small class="muted tiny">' + b.reg + '</small>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<p>' + b.desc + '</p>' +
      '<div class="broker-specs">' +
        '<span class="broker-tag">Spread: ' + b.spread + '</span>' +
      '</div>' +
      '<a class="btn small" href="' + b.officialUrl + '" target="_blank" rel="noopener noreferrer">Kunjungi Situs Resmi</a>' +
    '</article>';
  }

  container.innerHTML = html;
}

document.addEventListener('DOMContentLoaded', function() {
  try {
    renderBrokers();
  } catch (e) {
    var el = document.getElementById('broker-list');
    if (el) {
      el.innerHTML = '<div class="empty">Gagal memuat daftar broker.</div>';
    }
  }
});
