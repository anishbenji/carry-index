# 0049: The privacy wall

**Decision.** One public repository holds both apps, so private records never enter it. Three checks stand between the repository and the live site.
**They are never relaxed to meet a date.**

1. **Fields.** The site's data may hold only the fields in `packages/deploy/public-surface.json`. The names in `never-public.ts` may never appear.
2. **Canary.** The real build runs on made-up records. The public marker must come through and the private marker must not, in five encodings.
3. **Settings.** The deploy settings must equal an exact expected object, before the upload and again on the live site. Any unexpected access fails the deploy. When that
   also rolls it back: [deploying](../deploy.md#deploy).

How it holds together:

- **Seal, not scan.** The gate writes the deploy settings itself and copies only allow-listed files into a sealed folder outside the checkout. A file on no list
  stops the deploy. No `wrangler.*` file is tracked.
- **Deploys run only in GitHub Actions.** The build has no secrets. The deploy password exists only in the gate's step, in an environment
  that only `main` can use.
- **No empty deploys.** A build that equals the live one isn't uploaded; its live checks still run.
- `.gitignore` allows files by name, and a hook scans every push from the Mac.

**Accepted risk.** The two apps share one Cloudflare account. The deploy password may edit the public Worker only
([its scope](../deploy.md#settings-only-the-owner-changes)), but the owner has not yet accepted that as enough separation for private records. So no real Kit Watch record enters the account yet ([Kit Watch](0036-private-hostname.md)).

What we guard against, in full: [deploying](../deploy.md#what-we-guard-against).
