require('dotenv').config();
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { fetchTwelveDataMarket } = require('./market-provider');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
if (!process.env.SESSION_SECRET) console.warn('WARNING: Set SESSION_SECRET in .env before deployment.');
if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) console.warn('WARNING: Set ADMIN_USERNAME and ADMIN_PASSWORD in .env to enable admin login.');

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));

// Stateless signed-cookie session: survives Vercel serverless cold starts.
function readCookie(req, name) {
  const prefix = `${name}=`;
  const item = req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith(prefix));
  return item ? item.slice(prefix.length) : null;
}
function signSession(payload) {
  return crypto.createHmac('sha256', process.env.SESSION_SECRET).update(payload).digest('base64url');
}
function verifySession(token) {
  if (!token || !process.env.SESSION_SECRET) return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;
  const expected = signSession(payload);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(actualBuffer, expectedBuffer)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (data.admin !== true || !Number.isFinite(data.exp) || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}
app.use((req, res, next) => {
  req.session = verifySession(readCookie(req, 'tp_session'));
  req.isAdmin = req.session?.admin === true;
  next();
});
function setAdminSession(res) {
  const payload = Buffer.from(JSON.stringify({ admin: true, exp: Date.now() + 8 * 60 * 60 * 1000 })).toString('base64url');
  const token = `${payload}.${signSession(payload)}`;
  res.setHeader('Set-Cookie', `tp_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800${process.env.NODE_ENV === 'production' || process.env.VERCEL ? '; Secure' : ''}`);
}
function clearSession(req, res) {
  res.setHeader('Set-Cookie', `tp_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${process.env.NODE_ENV === 'production' || process.env.VERCEL ? '; Secure' : ''}`);
}
const adminOnly = (req, res, next) => req.isAdmin ? next() : res.status(401).json({ error: 'Admin login required.' });
const authLimiter = rateLimit({ windowMs: 15 *  60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false });

// Supabase REST + Storage. Secret key is server-only; never expose it in public files.
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'tradepro-uploads';
if (!SUPABASE_URL) console.warn('WARNING: Set SUPABASE_URL in server environment.');
if (!SUPABASE_KEY) console.warn('WARNING: Set SUPABASE_SECRET_KEY in server environment. Supabase data routes will not work.');

async function sb(path, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error('Supabase belum dikonfigurasi. Atur SUPABASE_URL dan SUPABASE_SECRET_KEY pada Environment server.');
  const response = await fetch(`${SUPABASE_URL}${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      ...(options.body && !(options.body instanceof Buffer) ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(20000)
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
  if (!response.ok) throw new Error(data?.message || data?.hint || data?.error || `Supabase error (${response.status})`);
  return data;
}
const sbSelect = (table, query='') => sb(`/rest/v1/${table}?${query}`);
const sbInsert = (table, row) => sb(`/rest/v1/${table}`, { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) });
const sbDelete = (table, query) => sb(`/rest/v1/${table}?${query}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
async function uploadToSupabase(file, folder) {
  const ext = path.extname(file.originalname).toLowerCase();
  const objectPath = `${folder}/${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
  await sb(`/storage/v1/object/${STORAGE_BUCKET}/${objectPath.split('/').map(encodeURIComponent).join('/')}`, {
    method: 'POST', body: file.buffer,
    headers: { 'Content-Type': file.mimetype, 'x-upsert': 'false' }
  });
  return `${SUPABASE_URL}/storage/v1/object/public/${STORAGE_BUCKET}/${objectPath.split('/').map(encodeURIComponent).join('/')}`;
}
async function deleteStorageUrl(url) {
  if (!url) return;
  const marker = `/storage/v1/object/public/${STORAGE_BUCKET}/`;
  const at = url.indexOf(marker);
  if (at < 0) return;
  const objectPath = url.slice(at + marker.length);
  await sb(`/storage/v1/object/${STORAGE_BUCKET}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [decodeURIComponent(objectPath)] }) });
}

const allowedMime = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 }, fileFilter: (req, file, cb) => allowedMime.has(file.mimetype) ? cb(null, true) : cb(new Error('Format file tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF.')) });

app.use(express.static(path.join(ROOT, 'public')));

app.get('/api/session', (req, res) => res.json({ admin: req.isAdmin }));
app.post('/api/admin/login', authLimiter, (req, res) => {
  const { username, password } = req.body || {};
  const expectedUser = process.env.ADMIN_USERNAME;
  const expectedPass = process.env.ADMIN_PASSWORD;
  if (!expectedUser || !expectedPass || !process.env.SESSION_SECRET || expectedUser === 'change-this-username' || expectedPass === 'change-this-password') {
    return res.status(503).json({ error: 'Login admin belum dikonfigurasi. Atur ADMIN_USERNAME, ADMIN_PASSWORD, dan SESSION_SECRET di Environment Variables.' });
  }
  if (username !== expectedUser || password !== expectedPass) return res.status(401).json({ error: 'Login gagal. Periksa username dan password.' });
  setAdminSession(res); res.json({ ok: true });
});
app.post('/api/admin/logout', (req, res) => { clearSession(req, res); res.json({ ok: true }); });

app.get('/api/posts', async (req, res, next) => {
  try {
    const posts = await sbSelect('posts', 'select=*&order=pinned.desc,created_at.desc');
    const comments = await sbSelect('comments', 'select=id,post_id,parent_id,name,body,is_admin,created_at&order=created_at.asc');
    const likes = await sbSelect('likes', 'select=post_id');
    res.json(posts.map(p => ({ ...p, likes: likes.filter(l => l.post_id === p.id).length, comments: comments.filter(c => c.post_id === p.id) })));
  } catch (e) { next(e); }
});
app.post('/api/posts', adminOnly, upload.single('image'), async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim(), body = String(req.body.body || '').trim();
    if (!title || !body) return res.status(400).json({ error: 'Judul dan analisa wajib diisi.' });
    const image = req.file ? await uploadToSupabase(req.file, 'posts') : null;
    const rows = await sbInsert('posts', { title, body, image });
    res.status(201).json({ id: rows[0].id });
  } catch (e) { next(e); }
});
app.delete('/api/posts/:id', adminOnly, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const rows = await sbSelect('posts', `select=id,image&id=eq.${id}`);
    if (rows[0]?.image) await deleteStorageUrl(rows[0].image);
    await sbDelete('comments', `post_id=eq.${id}`);
    await sbDelete('likes', `post_id=eq.${id}`);
    await sbDelete('posts', `id=eq.${id}`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});
app.post('/api/posts/:id/like', async (req, res, next) => {
  try {
    const visitor = String(req.body.visitorId || '').slice(0, 100);
    if (!visitor) return res.status(400).json({ error: 'Visitor ID diperlukan.' });
    const id = Number(req.params.id);
    const existing = await sbSelect('likes', `select=id&post_id=eq.${id}&visitor_id=eq.${encodeURIComponent(visitor)}`);
    if (existing.length) await sbDelete('likes', `id=eq.${existing[0].id}`);
    else await sbInsert('likes', { post_id: id, visitor_id: visitor });
    const all = await sbSelect('likes', `select=id&post_id=eq.${id}`);
    res.json({ liked: !existing.length, likes: all.length });
  } catch (e) { next(e); }
});
app.post('/api/posts/:id/comments', async (req, res, next) => {
  try {
    const name = String(req.body.name || 'Pengunjung').trim().slice(0, 60), body = String(req.body.body || '').trim().slice(0, 1500), parentId = req.body.parentId ? Number(req.body.parentId) : null;
    if (!body) return res.status(400).json({ error: 'Komentar tidak boleh kosong.' });
    const postId = Number(req.params.id);
    if (parentId) {
      const parent = await sbSelect('comments', `select=id&post_id=eq.${postId}&id=eq.${parentId}`);
      if (!parent.length) return res.status(400).json({ error: 'Komentar induk tidak ditemukan.' });
    }
    const rows = await sbInsert('comments', { post_id: postId, parent_id: parentId, name: req.isAdmin ? 'Admin TRADER KAMPUNG' : name, body, is_admin: !!req.isAdmin });
    res.status(201).json({ id: rows[0].id });
  } catch (e) { next(e); }
});
app.delete('/api/comments/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const rows = await sbSelect('comments', `select=*&id=eq.${id}`);
    const comment = rows[0];
    if (!comment) return res.status(404).json({ error: 'Komentar tidak ditemukan.' });
    if (!req.isAdmin && (comment.is_admin || comment.name !== String(req.body?.name || '').trim())) return res.status(403).json({ error: 'Tidak diizinkan menghapus komentar ini.' });
    await sbDelete('comments', `parent_id=eq.${id}`);
    await sbDelete('comments', `id=eq.${id}`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

app.get('/api/materials', async (req, res, next) => {
  try {
    const rows = await sbSelect('materials', 'select=id,title,category,description,access,filename,created_at&order=created_at.desc');
    res.json(rows.map(m => ({ ...m, url: m.filename })));
  } catch (e) { next(e); }
});
app.post('/api/materials', adminOnly, upload.single('pdf'), async (req, res, next) => {
  try {
    if (!req.file || req.file.mimetype !== 'application/pdf') return res.status(400).json({ error: 'Pilih file PDF.' });
    const title = String(req.body.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Judul materi wajib diisi.' });
    const url = await uploadToSupabase(req.file, 'materials');
    const rows = await sbInsert('materials', { title, category: String(req.body.category || 'Trading').slice(0,80), description: String(req.body.description || '').slice(0,500), access: ['public','member','premium'].includes(req.body.access) ? req.body.access : 'public', filename: url });
    res.status(201).json({ id: rows[0].id });
  } catch (e) { next(e); }
});
app.delete('/api/materials/:id', adminOnly, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const rows = await sbSelect('materials', `select=filename&id=eq.${id}`);
    if (rows[0]?.filename) await deleteStorageUrl(rows[0].filename);
    await sbDelete('materials', `id=eq.${id}`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});
app.get('/api/settings', async (req, res, next) => {
  try {
    const rows = await sbSelect('settings', 'select=key,value');
    res.json(Object.fromEntries(rows.map(r => [r.key, r.value])));
  } catch (e) { next(e); }
});
app.put('/api/settings', adminOnly, async (req, res, next) => {
  try {
    const allowed = ['telegram','whatsapp','youtube','instagram','facebook','x'];
    for (const key of allowed) if (typeof req.body[key] === 'string') {
      await sb(`/rest/v1/settings?key=eq.${key}`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ key, value: req.body[key].slice(0,500) }) });
    }
    res.json({ ok: true });
  } catch (e) { next(e); }
});

let twelveDataCache = null;
let twelveDataRequest = null;

app.get('/api/market', async (req, res) => {
  const fallback = [
    {symbol:'XAUUSD',price:'—',change:'',direction:'flat'}, {symbol:'EURUSD',price:'—',change:'',direction:'flat'},
    {symbol:'GBPUSD',price:'—',change:'',direction:'flat'}, {symbol:'BTCUSD',price:'—',change:'',direction:'flat'},
    {symbol:'USDJPY',price:'—',change:'',direction:'flat'}, {symbol:'WTI',price:'—',change:'',direction:'flat'}
  ];
  const url = process.env.MARKET_API_URL;
  const apiKey = process.env.TWELVE_DATA_API_KEY;
  if (!url && !apiKey) return res.json({ live: false, message: 'Atur TWELVE_DATA_API_KEY di Environment Variables.', items: fallback });
  if (!url && apiKey) {
    if (twelveDataCache && twelveDataCache.expiresAt > Date.now()) return res.json(twelveDataCache.data);
    if (!twelveDataRequest) {
      twelveDataRequest = fetchTwelveDataMarket(apiKey)
        .then(data => {
          twelveDataCache = { data, expiresAt: Date.now() + 60_000 };
          return data;
        })
        .finally(() => { twelveDataRequest = null; });
    }
    return res.json(await twelveDataRequest);
  }
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
    const data = await response.json();
    if (!response.ok) throw new Error('Penyedia data menolak permintaan.');
    res.json({ live: true, items: Array.isArray(data) ? data : data.items || [] });
  } catch {
    res.json({ live: false, message: 'Penyedia data market tidak dapat diakses.', items: fallback });
  }
});

app.use((err, req, res, next) => { console.error(err.message); res.status(err instanceof multer.MulterError ? 400 : 500).json({ error: err.message || 'Terjadi kesalahan.' }); });
// Vercel detects this Express app from server.js. Keep a listener only for local development.
if (!process.env.VERCEL) {
  app.listen(PORT, () => console.log(`TRADER KAMPUNG running at http://localhost:${PORT}`));
}
module.exports = app;
