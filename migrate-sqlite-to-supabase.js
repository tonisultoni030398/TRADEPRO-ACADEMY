require('dotenv').config();
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'tradepro-uploads';
if (!url || !key) throw new Error('Isi SUPABASE_URL dan SUPABASE_SECRET_KEY di environment terlebih dahulu.');
const dataDir = process.env.DATA_DIR || __dirname;
const dbPath = process.argv[2] || path.join(dataDir, 'tradepro.sqlite');
const uploadDir = process.env.DATA_DIR ? path.join(process.env.DATA_DIR, 'uploads') : path.join(__dirname, 'uploads');
const db = new Database(dbPath, { readonly: true });

async function request(endpoint, options={}) {
  const response = await fetch(url + endpoint, { ...options, headers: { apikey:key, Authorization:`Bearer ${key}`, ...(options.headers||{}) } });
  const body = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${body}`);
  try { return body ? JSON.parse(body) : null; } catch { return body; }
}
async function putRow(table, row) {
  return request(`/rest/v1/${table}?on_conflict=id`, { method:'POST', headers:{'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'}, body:JSON.stringify(row) });
}
async function uploadLocal(localName, folder) {
  if (!localName) return null;
  const fileName = path.basename(localName);
  const localPath = path.join(uploadDir, fileName);
  if (!fs.existsSync(localPath)) { console.warn(`File tidak ditemukan, dilewati: ${localPath}`); return null; }
  const ext = path.extname(fileName).toLowerCase();
  const mime = ext === '.pdf' ? 'application/pdf' : ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  const objectPath = `${folder}/${fileName}`;
  await request(`/storage/v1/object/${bucket}/${objectPath.split('/').map(encodeURIComponent).join('/')}`, { method:'POST', body:fs.readFileSync(localPath), headers:{'Content-Type':mime,'x-upsert':'true'} });
  return `${url}/storage/v1/object/public/${bucket}/${objectPath.split('/').map(encodeURIComponent).join('/')}`;
}

(async()=>{
  const posts = db.prepare('SELECT * FROM posts').all();
  for (const p of posts) {
    let image = p.image;
    if (image && image.startsWith('/uploads/')) image = await uploadLocal(image, 'posts');
    await putRow('posts', { id:p.id, title:p.title, body:p.body, image, created_at:new Date(p.created_at.replace(' ','T')+'Z').toISOString(), pinned:!!p.pinned });
  }
  for (const c of db.prepare('SELECT * FROM comments').all()) await putRow('comments', { id:c.id, post_id:c.post_id, parent_id:c.parent_id, name:c.name, body:c.body, is_admin:!!c.is_admin, created_at:new Date(c.created_at.replace(' ','T')+'Z').toISOString() });
  for (const l of db.prepare('SELECT * FROM likes').all()) await putRow('likes', { id:l.id, post_id:l.post_id, visitor_id:l.visitor_id, created_at:new Date(l.created_at.replace(' ','T')+'Z').toISOString() });
  for (const m of db.prepare('SELECT * FROM materials').all()) {
    const fileUrl = await uploadLocal(m.filename, 'materials');
    if (fileUrl) await putRow('materials', { id:m.id, title:m.title, category:m.category, description:m.description||'', access:m.access||'public', filename:fileUrl, created_at:new Date(m.created_at.replace(' ','T')+'Z').toISOString() });
  }
  for (const s of db.prepare('SELECT * FROM settings').all()) await request('/rest/v1/settings?on_conflict=key', { method:'POST', headers:{'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'}, body:JSON.stringify(s) });
  console.log(`Migrasi selesai: ${posts.length} postingan, komentar/like, materi, dan pengaturan.`);
  db.close();
})().catch(e=>{ console.error('Migrasi gagal:',e.message); process.exit(1); });
