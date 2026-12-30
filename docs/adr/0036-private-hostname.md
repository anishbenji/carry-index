# 0036: Kit Watch, the private app

**Decision.** Kit Watch is one app at `kit.carryjournal.com`, on its own Worker, separate from the public site. It isn't built yet. These
rules bind whoever builds it:

- **Sign-in:** Cloudflare Access with Google, and a one-time email code as the fallback. An outside tool signs in through the same gate and
  sees only what it was given.
- **Publishing:** private records reach the public site only through a publish step that a person reviews.
- **No real records are imported** until they are kept apart from the deploy passwords, in a way the owner has accepted, and the app's own
  deploy checks work.
- **Medicine stays out** of the app.
- **Other people appear as roles,** never by name.
- **Answers to a debrief start private.**
- **Only the photos and videos the owner chooses** are uploaded, to private storage.
- Its deploys use their own workflow, environment and password, and never share the public site's.

**Why.** Purchases, health details and other people's names are the most harmful things this project could leak. Its host name can be seen
in public records, but shows only that a private app exists.
