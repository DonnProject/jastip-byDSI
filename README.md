<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/2cddf1fa-4055-409a-aaa3-25a5d334613a

## Run Locally

**Prerequisites:** Node.js 22 or newer (`firebase-admin` 14 requires Node 22+; declared in `package.json` for deployment platforms).

Vercel builds with `npm run build`. The Express application is bundled to `build/server.cjs` and explicitly included in the `/api/index.ts` function package; do not change the handler to import the unbundled root `server.ts`, which is not guaranteed to be present in Vercel's function filesystem.


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Database and payment-receipt migration

Before deploying the private receipt and tracking changes:

1. Take and verify a database backup and a Storage export. Do not remove the legacy `payment_receipt` column or its values during this migration.
2. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the server/Vercel environment. The service-role key bypasses RLS; keep it server-only and never prefix it with `VITE_`. Rotate any previously exposed/default admin passwords. Legacy admin rows using the deprecated static SHA-256 password must be rehashed by an operator before deployment; run `npm run admin:password -- <username>` locally to set a new password through a hidden terminal prompt. The account rows are retained.
3. If retaining Firebase as the fallback database, set server-only `FIREBASE_SERVICE_ACCOUNT` (service-account JSON) and matching `FIREBASE_PROJECT_ID` / `FIREBASE_DATABASE_ID`, or use Application Default Credentials locally. Never expose these credentials with a `VITE_` prefix. Grant the service account only required server-side Firestore access (for example, `roles/datastore.user`); the checked-in Firebase client config is not server authentication.
   - In Firebase Console, open the exact project and Firestore database used by the app, go to **Firestore Database → Rules**, replace the rules with this repository's `firestore.rules`, and click **Publish**. Confirm unauthenticated client SDK reads and writes are denied. Server operations continue through Firebase Admin and IAM; verify them using the server credentials before and after publishing.
   - This repository has no Firebase CLI deployment configuration, so do not assume a `firebase deploy` command targets the correct project/database. Supabase remains authoritative whenever configured; an unavailable configured Supabase will not fall back to Firebase.
4. Run `supabase_schema.sql` in the Supabase SQL Editor during a maintenance window. It enables RLS without public table policies, makes `payment-receipts` private, removes policies targeting that bucket, adds a restrictive policy that denies client access to that bucket even if a generic storage policy exists, maps existing public Storage URLs to private object paths, and creates the atomic shared rate-limit functions/table. The order-code sequence is initialized from existing data; pause order creation while applying the script. Existing Firebase deployments store the shared limiter counters in a server-only Firestore collection using Admin SDK transactions.
5. With the same server-only credentials available locally, run `npm run migrate:receipts`. This pages in stable, ascending order-ID batches and copies legacy image data URLs into the private bucket. Unsupported values are reported and left untouched. Original `payment_receipt` values remain in the database; existing URL-based receipts remain in Storage and the SQL migration records their object paths. The script rechecks ambiguous updates before removing an uploaded object and reports cleanup failures.
6. In Supabase, verify the bucket is private, public/anonymous reads fail, and authenticated admin endpoints return only short-lived signed URLs. Purge any CDN/cache copies of previously public receipt URLs. Keep the backup and old database values until the migrated receipts have been reviewed.
7. Existing order codes are no longer credentials. An admin must issue a new tracking token for each existing order and deliver its tracking link privately to that customer. Do not send tokens through public channels.

Tracking, receipt-upload, and admin-login limits now use atomic shared counters in the selected database, keyed by a SHA-256 digest of the limiter key. No separate paid rate-limit service is required. If the shared database is unavailable, the protected routes fail closed with HTTP 503. Expired Supabase and Firestore counter records are reset when next used, but old unused keys are not automatically purged; arrange periodic cleanup of expired rate-limit rows/documents for long-lived deployments.

The CSP keeps `unsafe-inline` for styles because the existing React UI uses dynamic inline style attributes and the print page uses Tailwind's runtime stylesheet. Inline scripts and event handlers are not allowed; print actions run from the same-origin `/print.js`. The Tailwind CDN is allowlisted as a specific script origin for the print view. Self-hosting compiled print CSS would allow removing the CDN script and inline-style exception. Configure image origins explicitly as comma-separated HTTPS origins in `CSP_IMAGE_ORIGINS` when products use other external hosts. Set `AI_STUDIO_PREVIEW=true` only when the deployment must be framed by `https://aistudio.google.com`; production otherwise permits same-origin framing only.

### Receipt migration backup and rollback

- Before changing policies or migrating, pause receipt uploads, take a verified database backup and Storage export, and record the backup timestamp. Keep the original `payment_receipt` column/data and the exported objects unchanged until post-migration review is complete.
- Run the SQL changes and receipt script in staging first. Compare eligible legacy-row counts with migrated plus skipped counts; inspect sample admin signed URLs and ensure anonymous reads still fail.
- If application rollback is needed, redeploy the previous app version but **keep the bucket private and do not restore public-read policies**. The preserved legacy values remain available to a compatible recovery process. If rolling back only copied `receipts/legacy-*.{jpg,png,webp}` objects, first back up the order-to-object mapping, clear `payment_receipt_path` only for those exact migrated rows, verify no order points at those paths, then delete those copied objects. Do not clear paths for existing Storage URLs or later customer uploads.
- If a database/storage restore is necessary, restore the verified paired backups in a maintenance window and verify row/object references before reopening uploads. Never delete original receipt values or make the bucket public as a rollback shortcut.

## Verification commands

- `npm test` runs focused order-token, public-data-shaping, and receipt-validation tests.
- `npm run lint` checks TypeScript.
- `npm run build` builds the frontend and standalone Express server bundle.
