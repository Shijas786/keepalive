# KeepAlive

An infrastructure sponsorship pilot for the Vibed Cards track. A project publishes estimated monthly costs, supporters sponsor a virtual card load, and receipts and a README badge reflect its estimated runway. This is a test application. It does not move money, provision usable cards or submit Solana transactions.

## Local demo

Use Node.js 24. From this folder:

```sh
npm ci
npm run build
npm start
```

Open http://127.0.0.1:3000. `npm test` uses temporary in-memory databases and local provider fixtures. To edit the frontend, run `npm run dev` in a second terminal with the API on port 3000. Run one API process per persistent disk. `keepalive.sqlite` holds sessions, projects, saved projects, payments and receipts. It is not included with the source. Session ownership is tied to a browser cookie, not an account. Don't use this as a public production service.

1. Select **Add project**, enter a public repository path and $30 of estimated monthly costs. The default example costs sum to $30.
2. Open the link as a supporter. A simulated $25 load estimates $36.10 including the online virtual card issue and load fees. Confirm, then open the receipt. Only $25 goes on the card. Additional loads omit the issue fee.
3. In the original browser, simulate a $10 Railway charge. The remaining $15 gives 15 estimated days. Change monthly costs to $60 and the badge drops to 7 days.
4. Copy the sponsor link and the badge Markdown. A localhost image won't work for GitHub visitors; use a public HTTPS origin for that. GitHub caches images, so README changes need not be immediate.

The three-dimensional landscape uses Three.js instanced meshes, an orthographic camera and a procedural forest. The project heart matches the runway meter: below 10 days orange, 10–20 amber, otherwise green. Motion respects reduced-motion preferences. A static Three.js camera projection renders on Canvas 2D when WebGL2 is unavailable.

## Vercel deployment

Use Node.js 24 and the Vite preset. `vercel.json` routes the API and badges to `api/dispatch.js`, protects pages with a content security policy and sends project deep links to React. Only publish source files and the lockfile, never local databases or `.env` files.

- **Browser demo**: set `KEEPALIVE_MODE=browser`, leave `DATABASE_URL` and provider keys unset. Visitors try projects, payments and purchases in local storage. No server writes, shared links, GitHub verification or publicly updating badges. Browser storage is editable and is never imported into Postgres.
- **Shared pilot**: use a dedicated empty Postgres database with TLS. Put its pooled URL in the production-only sensitive `DATABASE_URL` setting, remove `KEEPALIVE_MODE` and redeploy. Do not use production data in previews. The first request creates tables and seed projects under a transaction lock. A missing database does not silently switch to a demo unless explicitly configured. `GET /api/health` reports storage and payment mode. Test project links in a separate browser and check a badge after a load and a charge.
- **Limits**: ten projects per browser session and 250 total including samples. Per IP, up to 60 writes per minute and 10 project creations or repository checks combined per hour. The shared directory lists verified and sample projects; other projects are accessible via direct link, ownership, saved or sponsored history. Only the 40 newest receipts per project are returned. Totals include all entries.
- **Operations**: Keep database backups and test restores before sharing with users. Monitor function errors and database capacity. Roll back to a known working deployment with compatible storage settings if needed. Confirm `/api/health` and a sample project after every deploy. Browser-bound ownership has no account recovery. Do not accept real funds or enable live card issuance.

## Optional test integrations

- **Vibed**: create a private `.env` in this folder with `VIBED_API_KEY` (only a `vbd_test_` key is accepted) and `VIBED_WEBHOOK_SECRET`. Restart, then create a **new** project. Existing local examples always run in simulation. Register `https://YOUR_HOST/api/webhook` in the Vibed developer panel for a properly secured test deployment. See [API documentation](https://vibed.cards/developers/docs). The app requests a Solana USDC payment for an online virtual card, then uses `/sandbox/payments/{id}/pay` and payment status checks. Later payments are top-ups. No real transfers, settlement claims or wallet signatures. The review screen uses the provider's returned price if configured.
- **Webhook processing**: events require a valid raw-body signature and `livemode: false`. `payment.completed` causes a status lookup, and `card.transaction` causes a fetch of card history. Transaction IDs and payment IDs prevent duplicate credits. Test purchases in the maintainer panel use `/sandbox/cards/{id}/transactions`. Use **Refresh charges** if delayed. Positive amounts only count as refunds if explicitly labeled; do not treat loads as refund credits. Provider history and payment status can lag. This is not a full accounting reconciliation system.
- **GitHub**: for a project you manage, put the displayed verification marker in the public README on the default branch, then select **Check repository**. The server queries GitHub's public REST API and attempts a GitHub Pages HEAD check if applicable, without following redirects. It records the last reported push and check time. This is evidence of README access at verification time, not GitHub authentication or continuous monitoring.
- **Telegram**: server operator only. Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and `TELEGRAM_PROJECT` (the project's ID from its URL) for a chat you control. Updates to expenses, budget or sponsorship trigger a low-runway notification at seven days or fewer. It rearms after the estimate rises above seven. No timer or recurring reminders.
- Optional server settings: `PORT`, `HOST` (defaults to loopback) and `SECURE_COOKIE=1` when served over HTTPS. Store secrets outside source control. For self-hosted SQLite use a persistent disk and trusted HTTPS reverse proxy that preserves the original Host header.

## Trust limits

Sample repositories, participants, transactions and aggregate statistics are fictional; real activity would need separate reporting. Project totals count contributing browser sessions per project plus seeded demo sponsors, not unique people. The ledger and runway are estimates, not a verified bank balance or guarantee of uptime. Funding preferences are advisory, not merchant restrictions. Only an allowlisted merchant label, amount and date are displayed for charges. A virtual card purchase is not proof it was used for the specified repository.

The simulator uses the published $10.05 issue and 3.8% + $0.10 load fee schedule; actual provider pricing may differ. Do not enable real funding without verifying third-party sponsorship, cardholder eligibility, dispute/refund handling, regulatory obligations and issuer terms with Vibed. Do not put production keys in this pilot.
