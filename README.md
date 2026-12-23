# TRADER KAMPUNG Forex Academy — Project

Responsive forex education website with a market ticker, admin analysis posts, public comments and likes, PDF materials, social links, an economic calendar, and a trading calculator.

## Requirements
- Node.js 20 or newer
- npm

## Run locally
1. Extract the ZIP.
2. Open a terminal in this folder.
3. Run `npm install`.
4. Copy `.env.example` to `.env`.
5. Replace the example values with a strong `SESSION_SECRET`, `ADMIN_USERNAME`, and `ADMIN_PASSWORD` in `.env`. Admin login is disabled until both admin credentials are configured; there is no default password.
6. Run `npm start`.
7. Open `http://localhost:3000`.

Do not deploy with the example/default admin password or a weak session secret.

## Deploy to Render
1. Push this project to a GitHub repository. Do not commit `.env`, the SQLite database, or uploaded files.
2. In Render, choose **New → Blueprint** and connect the repository containing `render.yaml`.
3. Review the Blueprint and create the service. It uses a paid Starter web service with a 1 GB persistent disk; Render's free web services do not support persistent disks.
4. After the first deploy, open the service's **Environment** settings to view the generated `ADMIN_PASSWORD`. The username is `admin`. Keep the password private; you can change it there and redeploy.
5. Open the service's `onrender.com` URL and sign in using those credentials.

The persistent disk stores the SQLite database and uploaded PDFs/images at `/var/data`. Do not remove the disk if you want to keep this data. To use Twelve Data, add `TWELVE_DATA_API_KEY` in the Render service's **Environment** settings. The server calls Twelve Data directly and caches its quote results for 60 seconds; do not put the key in browser code or `MARKET_API_URL`. Alternatively, `MARKET_API_URL` can point to a custom server-side endpoint returning market data. Check your Twelve Data plan for symbol coverage and API-credit limits. This starter stores login sessions in memory, so a deploy or restart signs the admin out.

## Included features
- Responsive layout for mobile, tablet, and desktop.
- Dark/light theme toggle.
- Market ticker and Market Watch API endpoint.
- Embedded forex economic calendar with major currency-region event filters.
- Admin login and admin dashboard.
- Admin-only image upload for trading analysis posts.
- Public likes and comments (no account required).
- Admin PDF upload and in-browser PDF viewing.
- Admin-managed Telegram, WhatsApp, YouTube, Instagram, Facebook, and X links.
- Trading calculator for balance-based lot sizing, risk, stop loss, and risk/reward targets.
- SQLite database and uploaded files stored under `DATA_DIR` (the project folder locally and `/var/data` on Render).

## Important implementation notes
- **Market prices require a provider.** Set `TWELVE_DATA_API_KEY` on Render to use Twelve Data, or set `MARKET_API_URL` to a custom server-side endpoint returning an array like:
  ```json
  [
    {"symbol":"XAUUSD","price":"2,650.10","change":"+0.32%","direction":"up"},
    {"symbol":"EURUSD","price":"1.0821","change":"-0.08%","direction":"down"}
  ]
  ```
  Do not put private API keys in browser JavaScript. Confirm provider licensing, symbol coverage, and whether prices are delayed.
- The forex calendar is embedded from TradingView and requires visitors' browsers to access TradingView.
- The trading calculator rounds position size down to 0.01 lots. Enter pip value in the same currency as the account balance; the default value is only an example and must be checked against the broker and instrument.
- The PDF viewer uses the browser's built-in PDF support. For consistent cross-browser rendering, a production deployment can bundle Mozilla PDF.js.
- This starter has public/admin roles. The `member` and `premium` material labels are stored, but member registration, subscriptions, and entitlement enforcement are not implemented yet. Until that is added, do not upload confidential or paid-only material.
- Public comments are open as requested. Add CAPTCHA, moderation queue, and stronger rate limits before public production launch.
- Session storage is in memory for this starter. Replace with a persistent session store, HTTPS, CSRF protection, and secure operational settings before production.
- Uploaded files are stored locally. For production, use private object storage and signed URLs, validate file signatures, scan uploads, and back up the database and files.
- Like identity is browser-local and can be reset; it is not a verified user identity.
- This project is a development starter, not a financial service or trading signal provider.
