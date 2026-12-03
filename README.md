<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/2cddf1fa-4055-409a-aaa3-25a5d334613a

## Run Locally

**Prerequisites:** Node.js 22 or newer (`firebase-admin` 14 requires Node 22+; declared in `package.json` for deployment platforms).


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Database and payment-receipt migration

Before deploying the private receipt and tracking changes:

1. Take and verify a database backup and a Storage export. Do not remove the legacy `payment_receipt` column or its values during this migration.
2. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the server/Vercel environment. The service-role key bypasses RLS; keep it server-only and never prefix it with `VITE_`. Rotate any previously exposed/default admin passwords. Legacy admin rows using the deprecated static SHA-256 password must be rehashed by an operator before deployment; run `npm run admin:password -- <username>` locally to set a new password through a hidden terminal prompt. The account rows are retained.
3. If retaining Firebase as the fallback database, configure `FIREBASE_SERVICE_ACCOUNT` with a server-only service-account JSON secret (or Google Application Default Credentials) and set the matching `FIREBASE_PROJECT_ID`/database ID. Grant that service account only the server-side Firestore access the app needs; never expose its credentials to the browser. The checked-in Firebase client config is not server authentication. The server now uses Firebase Admin, which bypasses Firestore rules; browser clients are denied by `firestore.rules`. Verify Firebase Admin can read/write the intended database before applying the deny-all rules from the Firebase console to that exact database. This repository has no Firebase CLI deployment configuration, so do not assume a `firebase deploy` command targets the correct database. Supabase remains authoritative whenever configured; an unavailable configured Supabase will not fall back to Firebase.
4. Run `supabase_schema.sql` in the Supabase SQL Editor during a maintenance window. It enables RLS without public table policies, makes `payment-receipts` private, removes policies targeting that bucket, adds a restrictive policy that denies client access to that bucket even if a generic storage policy exists, maps existing public Storage URLs to private object paths, and creates the atomic shared rate-limit functions/table. The order-code sequence is initialized from existing data; pause order creation while applying the script. Existing Firebase deployments store the shared limiter counters in a server-only Firestore collection using Admin SDK transactions.
5. With the same server-only credentials available locally, run `npm run migrate:receipts`. This copies legacy image data URLs into the private bucket and records their object paths. Unsupported or invalid values are reported and left untouched. Existing URL-based receipts remain in Storage; the SQL migration records their object paths.
6. In Supabase, verify the bucket is private, public/anonymous reads fail, and authenticated admin endpoints return only short-lived signed URLs. Purge any CDN/cache copies of previously public receipt URLs. Keep the backup and old database values until the migrated receipts have been reviewed.
7. Existing order codes are no longer credentials. An admin must issue a new tracking token for each existing order and deliver its tracking link privately to that customer. Do not send tokens through public channels.

Tracking, receipt-upload, and admin-login limits now use atomic shared counters in the selected database, keyed by a SHA-256 digest of the limiter key. No separate paid rate-limit service is required. If the shared database is unavailable, the protected routes fail closed with HTTP 503. Configure CSP image origins explicitly with comma-separated HTTPS origins in `CSP_IMAGE_ORIGINS` when admin-managed products use non-default external image hosts. Set `AI_STUDIO_PREVIEW=true` only when the deployment must be framed by `https://aistudio.google.com`; production defaults to same-origin framing only.

## Verification commands

- `npm test` runs focused order-token, public-data-shaping, and receipt-validation tests.
- `npm run lint` checks TypeScript.
- `npm run build` builds the frontend and standalone Express server bundle.
