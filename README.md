<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/2cddf1fa-4055-409a-aaa3-25a5d334613a

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Database and payment-receipt migration

Before deploying the private receipt and tracking changes:

1. Take and verify a database backup and a Storage export. Do not remove the legacy `payment_receipt` column or its values during this migration.
2. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the server/Vercel environment. The service-role key bypasses RLS; keep it server-only and never prefix it with `VITE_`. Rotate any previously exposed/default admin passwords. Legacy admin rows using the deprecated static SHA-256 password must be rehashed by an operator before deployment; run `npm run admin:password -- <username>` locally to set a new password through a hidden terminal prompt. The account rows are retained.
3. Run `supabase_schema.sql` in the Supabase SQL Editor during a maintenance window. It enables RLS without public table policies, makes `payment-receipts` private, removes policies targeting that bucket, and maps existing public Storage URLs to private object paths. The order-code sequence is initialized from existing data; pause order creation while applying the script.
4. With the same server-only credentials available locally, run `npm run migrate:receipts`. This copies legacy image data URLs into the private bucket and records their object paths. Unsupported or invalid values are reported and left untouched. Existing URL-based receipts remain in Storage; the SQL migration records their object paths.
5. In Supabase, verify the bucket is private, public/anonymous reads fail, and authenticated admin endpoints return only short-lived signed URLs. Purge any CDN/cache copies of previously public receipt URLs. Keep the backup and old database values until the migrated receipts have been reviewed.
6. Existing order codes are no longer credentials. An admin must issue a new tracking token for each existing order and deliver its tracking link privately to that customer. Do not send tokens through public channels.

The tracking/upload rate limits currently use the Express in-memory limiter. On multi-instance/serverless deployments, limits are per instance; configure a shared rate-limit store before relying on them as a global abuse-control boundary.

## Verification commands

- `npm test` runs focused order-token, public-data-shaping, and receipt-validation tests.
- `npm run lint` checks TypeScript.
- `npm run build` builds the frontend and standalone Express server bundle.
