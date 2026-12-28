# EAZY
QR table ordering with a kitchen dashboard and AI menu assistant.

## Deploy preview
Build command: `npm install`. Start command: `npm start`.

## Environment variables
- `STAFF_PIN`: private staff PIN.
- `TABLES`: number of tables (default 10).
- `BASE_URL`: public HTTPS URL after deployment, with no trailing slash.
- `ANTHROPIC_API_KEY`: optional; Claude API usage is billed.

## Important storage warning
This initial version stores orders, menu availability changes, and the QR signing secret in local files (`data/` and `menu.json`). Free Render web services have ephemeral storage, so changes can be lost when the service sleeps, restarts, or redeploys. Do not use this preview for real customer orders until persistent database storage is added.

## Local run
Requires Node.js 20.12 or newer. Run `npm install`, set environment variables, then `npm start`.
