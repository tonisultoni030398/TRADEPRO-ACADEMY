# TRADEPRO Academy — Supabase setup

This version keeps the existing public HTML/CSS and browser API calls. The Express server now stores Trading Feed posts, comments, likes, PDF materials, and social settings in Supabase. Uploaded images/PDFs are stored in Supabase Storage.

## 1. Create database tables and bucket
1. Open Supabase Dashboard → SQL Editor → New query.
2. Paste the full contents of `supabase-schema.sql` and click Run.

## 2. Configure the server environment
Set these environment variables on the hosting provider (Render → service → Environment), not in browser JavaScript:

- `SUPABASE_URL=https://rpgotgexjysjtwjqrpmj.supabase.co`
- `SUPABASE_SECRET_KEY=...` — create/copy a **Secret key** from Supabase → Project Settings → API Keys. This is server-only. Never use `sb_publishable_...` in this variable and never put a secret key in `public/`, HTML, or GitHub.
- `SUPABASE_STORAGE_BUCKET=tradepro-uploads`
- Keep `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `SESSION_SECRET` configured securely.

The publishable key is safe for public clients but this website's Express server uses a server-only secret key to keep database writes behind the existing admin routes. Do not send the secret key in chat.

## 3. Deploy
Commit the updated source files (excluding `.env`, database files, and uploads) to your deployment repository and redeploy the existing Render service. Keep the existing market API environment variables as needed.

## Notes
- Existing API endpoints and current frontend HTML/CSS are preserved.
- Existing SQLite data is not automatically copied. If you need to keep previous local posts/comments/PDF records, migrate them separately before switching production traffic.
- The `member` and `premium` labels remain labels only; membership/payment enforcement is not implemented by this project.
