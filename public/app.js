const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
const visitorId = localStorage.getItem('tp_visitor') || (() => { const id = 'v-' + crypto.randomUUID(); localStorage.setItem('tp_visitor', id); return id; })();
let isAdmin = false, tickerTimer = null, tickerPaused = false;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const toast = msg => { const el=$('#toast'); el.textContent=msg; el.classList.add('show'); setTimeout(()=>el.classList.remove('show'),2600); };
const api = async (url, options={}) => { const r=await fetch(url, options); const data=await r.json().catch(()=>({})); if(!r.ok) throw new Error(data.error || 'Permintaan gagal'); return data; };
const formData = form => new FormData(form);

function openModal(id){$('#'+id).classList.remove('hidden')}
function closeModal(id){$('#'+id).classList.add('hidden'); if(id==='pdfModal') $('#pdfFrame').src='about:blank';}
$$('[data-close]').forEach(b=>b.addEventListener('click',()=>closeModal(b.dataset.close)));
$$('.modal').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)closeModal(m.id)}));
$('#loginOpen').addEventListener('click',()=>openModal(isAdmin?'adminPanel':'adminModal'));
$('#menuToggle').addEventListener('click',()=>$('#mainNav').classList.toggle('open'));
$$('#mainNav a').forEach(a=>a.addEventListener('click',()=>$('#mainNav').classList.remove('open')));
$('#themeToggle').addEventListener('click',()=>document.body.classList.toggle('light'));
$('#year').textContent=new Date().getFullYear();

const loginForm = $('#loginForm');
if (loginForm) {
  loginForm.addEventListener('submit', async event => {
    event.preventDefault();
    const error = $('#loginError');
    error.textContent = '';
    const credentials = Object.fromEntries(new FormData(loginForm));

    try {
      await api('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials)
      });
      isAdmin = true;
      closeModal('adminModal');
      openModal('adminPanel');
    } catch (err) {
      error.textContent = err.message;
    }
  });
}

api('/api/session').then(session => {
  isAdmin = session.admin === true;
}).catch(error => {
  console.error('Gagal memeriksa sesi admin:', error);
});

$('#logoutBtn')?.addEventListener('click', async () => {
  try {
    await api('/api/admin/logout', { method: 'POST' });
    isAdmin = false;
    closeModal('adminPanel');
    toast('Anda telah keluar');
  } catch (error) {
    toast(error.message);
  }
});

$$('.admin-tabs [data-tab]').forEach(button => button.addEventListener('click', () => {
  $$('.admin-tabs [data-tab]').forEach(tab => tab.classList.toggle('active', tab === button));
  $$('.tab-content').forEach(tab => tab.classList.toggle('hidden', tab.id !== button.dataset.tab));
  if (button.dataset.tab === 'socialTab') loadSocial();
}));

const tradingCalculator = $('#tradingCalculator');
if(tradingCalculator){
  const calculatorFields = {
    balance: $('#accountBalance'),
    riskPercent: $('#accountRisk'),
    stopLossPips: $('#stopLossPips'),
    pipValuePerLot: $('#pipValue'),
    riskReward: $('#riskReward')
  };
  const formatAmount = value => `${value.toLocaleString('id-ID',{maximumFractionDigits:2})} ${$('#accountCurrency').value}`;
  const updateTradingCalculator = () => {
    try {
      const plan = calculateTradePlan(Object.fromEntries(Object.entries(calculatorFields).map(([key,input])=>[key,input.valueAsNumber])));
      $('#riskBudget').textContent = formatAmount(plan.riskBudget);
      $('#positionLots').textContent = plan.lots.toFixed(2);
      $('#actualRisk').textContent = formatAmount(plan.actualRisk);
      $('#takeProfitPips').textContent = `${plan.targetPips.toLocaleString('id-ID',{maximumFractionDigits:2})} pip`;
      $('#targetReward').textContent = formatAmount(plan.targetReward);
      $('#calculatorError').textContent = plan.belowMinimumLot
        ? 'Lot hasil di bawah minimum 0,01; cek minimum lot broker Anda.'
        : '';
    } catch (error) {
      $('#riskBudget').textContent = '—';
      $('#positionLots').textContent = '—';
      $('#actualRisk').textContent = '—';
      $('#takeProfitPips').textContent = '—';
      $('#targetReward').textContent = '—';
      $('#calculatorError').textContent = error.message;
    }
  };
  tradingCalculator.addEventListener('input',updateTradingCalculator);
  tradingCalculator.addEventListener('change',updateTradingCalculator);
  updateTradingCalculator();
}

async function loadMarket(){
  try { const d=await api('/api/market'); $('#marketStatus').textContent=d.live?(d.message?'● DATA PARSIAL':'● LIVE DATA'):(d.message||'● DATA BELUM TERHUBUNG'); $('#marketStatus').style.color=d.live?'var(--green)':'#f2c96c';
    const items=d.items||[]; $('#marketList').innerHTML=items.map(x=>`<div class="market-row"><div><strong>${esc(x.symbol)}</strong><br><small>${esc(x.name||'Market instrument')}</small></div><strong>${esc(x.price??'—')}</strong><span class="market-change ${x.direction==='down'?'down':x.direction==='up'?'up':''}">${esc(x.change||'—')}</span></div>`).join('') || '<div class="empty">Belum ada data.</div>';
    const repeated=[...items,...items]; $('#tickerTrack').innerHTML=repeated.map(x=>`<span class="ticker-item"><b>${esc(x.symbol)}</b>${esc(x.price??'—')} <strong class="${x.direction==='down'?'down':x.direction==='up'?'up':''}">${esc(x.change||'')}</strong></span>`).join('');
    $('#tickerTrack').classList.toggle('paused',tickerPaused);
  } catch(e){$('#marketStatus').textContent='● KONEKSI GAGAL'; $('#tickerTrack').textContent='Data market tidak tersedia';}
}
$('#tickerPause').addEventListener('click',()=>{tickerPaused=!tickerPaused;$('#tickerTrack').classList.toggle('paused',tickerPaused);$('#tickerPause').textContent=tickerPaused?'▶':'Ⅱ'});

async function loadMaterials(){
  try {const items=await api('/api/materials'); $('#materials').innerHTML=items.length?items.map(m=>`<article class="material-card"><span class="pdf-icon">▤ PDF</span><span class="material-meta">${esc(m.category)} · ${esc(m.access.toUpperCase())}</span><h3>${esc(m.title)}</h3><p>${esc(m.description||'Materi pembelajaran TRADER KAMPUNG.')}</p><button class="btn small" data-pdf="${esc(m.url)}" data-title="${esc(m.title)}">Baca di Web →</button>${isAdmin?`<button class="text-link" data-delete-material="${m.id}">Hapus materi</button>`:''}</article>`).join(''):'<div class="empty">Belum ada materi PDF. Admin dapat mengunggah materi melalui dashboard.</div>';
    $$('[data-pdf]').forEach(b=>b.addEventListener('click',()=>{ $('#pdfTitle').textContent=b.dataset.title; $('#pdfFrame').src=b.dataset.pdf+'#toolbar=1&navpanes=0'; openModal('pdfModal'); }));
    $$('[data-delete-material]').forEach(b=>b.addEventListener('click',async()=>{if(confirm('Hapus materi ini?')){try{await api('/api/materials/'+b.dataset.deleteMaterial,{method:'DELETE'});toast('Materi dihapus');loadMaterials()}catch(e){toast(e.message)}}}));
  } catch(e){$('#materials').innerHTML='<div class="empty">Materi belum dapat dimuat.</div>'}
}
function commentHtml(c, all){const replies=all.filter(x=>x.parent_id===c.id);return `<div class="comment ${c.is_admin?'admin-reply':''}"><strong>${esc(c.name)} ${c.is_admin?'<span class="admin-label">ADMIN</span>':''}</strong><p>${esc(c.body)}</p><small>${new Date(c.created_at.replace(' ','T')+'Z').toLocaleString('id-ID')} ${isAdmin?`· <button data-del-comment="${c.id}" class="inline-action">Hapus</button>`:''}</small>${replies.map(r=>commentHtml(r,all)).join('')}</div>`}
async function loadFeed(){
  try {const posts=await api('/api/posts');$('#feedList').innerHTML=posts.length?posts.map(p=>`<article class="feed-card"><div class="feed-card-head"><div class="avatar">TK</div><div><strong>Admin TRADER KAMPUNG <span class="admin-label">ADMIN</span></strong><small>Analisa Trading · ${esc(p.created_at)} ${p.pinned?'· 📌 Disematkan':''}</small></div>${isAdmin?`<button class="ticker-pause" data-del-post="${p.id}">Hapus</button>`:''}</div><div class="feed-body"><h3>${esc(p.title)}</h3><p>${esc(p.body)}</p>${p.image?`<img class="feed-image" src="${esc(p.image)}" alt="Gambar analisa ${esc(p.title)}" loading="lazy">`:''}</div><div class="feed-actions"><button data-like="${p.id}">👍 Suka · ${p.likes}</button><button data-focus-comments="${p.id}">▢ Komentar · ${p.comments.length}</button><button data-share="${p.id}">↗ Bagikan</button></div><div class="comments" id="comments-${p.id}">${p.comments.filter(c=>!c.parent_id).map(c=>commentHtml(c,p.comments)).join('') || '<small class="muted">Belum ada komentar. Jadilah yang pertama berdiskusi.</small>'}<form class="comment-form" data-comment-form="${p.id}"><input name="name" maxlength="60" placeholder="Nama Anda (opsional)" aria-label="Nama Anda"><input name="body" maxlength="1500" required placeholder="Tulis komentar atau masukan…" aria-label="Komentar"><button>Kirim</button></form></div></article>`).join(''):'<div class="empty">Belum ada analisa yang dipublikasikan.</div>';
    $$('[data-like]').forEach(b=>b.addEventListener('click',async()=>{try{const r=await api(`/api/posts/${b.dataset.like}/like`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({visitorId})});b.textContent=`${r.liked?'👍 Disukai':'👍 Suka'} · ${r.likes}`}catch(e){toast(e.message)}}));
    $$('[data-focus-comments]').forEach(b=>b.addEventListener('click',()=>$('#comments-'+b.dataset.focusComments).scrollIntoView({behavior:'smooth',block:'center'})));
    $$('[data-share]').forEach(b=>b.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(location.href+'#feed');toast('Link feed disalin')}catch{toast('Salin alamat halaman untuk berbagi')}}));
    $$('[data-comment-form]').forEach(f=>f.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(f);try{await api(`/api/posts/${f.dataset.commentForm}/comments`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:fd.get('name')||'Pengunjung',body:fd.get('body')})});toast('Komentar terkirim');loadFeed()}catch(err){toast(err.message)}}));
    $$('[data-del-comment]').forEach(b=>b.addEventListener('click',async()=>{if(confirm('Hapus komentar ini?')){try{await api('/api/comments/'+b.dataset.delComment,{method:'DELETE'});loadFeed()}catch(e){toast(e.message)}}}));
    $$('[data-del-post]').forEach(b=>b.addEventListener('click',async()=>{if(confirm('Hapus posting ini?')){try{await api('/api/posts/'+b.dataset.delPost,{method:'DELETE'});toast('Posting dihapus');loadFeed()}catch(e){toast(e.message)}}}));
  } catch(e){$('#feedList').innerHTML='<div class="empty">Trading Feed belum dapat dimuat.</div>'}
}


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
    telegram: '➤',
    whatsapp: '◉',
    youtube: '▶',
    instagram: '◎',
    facebook: 'f',
    x: '𝕏'
  };

  let settings = {};

  try {
    settings = await api('/api/settings');
  } catch (error) {
    console.error('Gagal mengambil sosial media:', error);
  }

  container.innerHTML = Object.keys(names).map(key => {
    return `
      <button
        type="button"
        data-social="${key}"
        aria-label="${names[key]}"
        title="${names[key]}"
      >${icons[key]}</button>
    `;
  }).join('');

  container.querySelectorAll('[data-social]').forEach(button => {
    button.addEventListener('click', () => {
      const key = button.dataset.social;
      const url = String(settings[key] || '').trim();

      if (!url) {
        alert('Admin belum menambahkan link ' + names[key] + '.');
        return;
      }

      try {
        const parsed = new URL(url);

        if (!['https:', 'http:'].includes(parsed.protocol)) {
          alert('Link sosial media tidak valid.');
          return;
        }

        window.open(parsed.href, '_blank', 'noopener,noreferrer');
      } catch {
        alert('Link sosial media tidak valid.');
      }
    });
  });
}

const socialForm = $('#socialForm');
if (socialForm) {
  socialForm.addEventListener('submit', async event => {
    event.preventDefault();
    const error = $('#socialError');
    error.textContent = '';
    const values = Object.fromEntries(
      ['telegram', 'whatsapp', 'youtube', 'instagram', 'facebook', 'x']
        .map(key => [key, socialForm.elements.namedItem(key).value.trim()])
    );

    try {
      await api('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values)
      });
      toast('Link sosial media berhasil disimpan');
      await loadSocial();
    } catch (err) {
      error.textContent = err.message;
    }
  });
}

loadSocial();
