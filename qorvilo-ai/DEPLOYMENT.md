# Deploy QORVILO AI on Render

The repository-root `render.yaml` configures a Node web service rooted at
`qorvilo-ai`, with a persistent disk for customer accounts and financial data.

1. Push the repository to GitHub and open Render's **New + → Blueprint** flow.
2. Connect `teddwashira/qorvilo-engineering-platform` and select the root
   `render.yaml` Blueprint.
3. Enter `GEMINI_API_KEY` as a secret when Render prompts for it. Do not commit
   the key or add it to this repository.
4. Create the service and wait for `/api/health` to pass.
5. Open the Render URL and register an account.

This Blueprint uses a paid Starter web service and a 5 GB persistent disk; the
app's SQLite database is stored on that disk. The local `.env` and database
files are ignored by Git and are not uploaded. Existing local account/statement
data will not be copied to the hosted service.

Render's Free web service can host a disposable demo, but its filesystem is
ephemeral: SQLite data is lost when the service spins down, restarts, or
redeploys. Free Render Postgres also expires after 30 days. For durable free
hosting, the app would need a separate database integration with an appropriate
free-tier provider; the current SQLite deployment is not suitable for that.
