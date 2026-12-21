# Run QORVILO AI on Render Free

The repository-root `render.yaml` creates a free Node web service rooted at
`qorvilo-ai`. The app uses `better-sqlite3`; Render sets `QORVILO_SQLITE` to
`/tmp/qorvilo.sqlite`, a writable location on the service's temporary
filesystem. The deployment build also compiles the isolated EvilCharts chart
widget into `public/evil-chart`. No paid persistent disk is required.

## Deploy

1. Push this repository to GitHub.
2. Sign in to Render, choose **New + → Blueprint**, and connect
   `teddwashira/qorvilo-engineering-platform`.
3. Select the repository's root `render.yaml` and create the Blueprint.
4. When prompted, enter `GEMINI_API_KEY` as a secret. The server will not start
   without it. Never commit the key or put it in a checked-in file.
5. Confirm the web service is on the **Free** plan and wait for deployment and
   the `/api/health` health check to succeed.
6. Open the service's `onrender.com` URL and register an account.

## SQLite and free-tier limits

SQLite is initialized automatically when the server starts. The database is
created at `QORVILO_SQLITE`; locally, the default is
`qorvilo-ai/data/qorvilo.sqlite`, which can be overridden in `.env`.
For local runs, build the chart assets with `npm run build:charts` from
`qorvilo-ai` before starting `node server.js`.

Render Free does not provide a persistent disk. Its filesystem, including
`/tmp`, is temporary, so account and transaction data can disappear after a
restart, redeploy, or service spin-down. Use this setup only for testing or a
disposable demo; do not rely on it to retain financial records. Local `.env`
and SQLite files are not uploaded, and existing local data is not migrated.

For production or durable user data, deploy with storage that persists across
restarts (for example, a paid Render disk with SQLite, or an external database)
and update `QORVILO_SQLITE` or the database integration accordingly.
