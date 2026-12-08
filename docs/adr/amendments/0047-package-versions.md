# Amendment to ADR-0047: Vitest 5.1.2, one Wrangler, three packages moved by hand

- **Status:** Proposed. Accepted when the owner merges the pull request that carries it.
- **Amends:** [ADR-0047](../0047-toolchain.md), "Tests" (Vitest 5.1.1) and the consequence "Two Wrangler versions are
  installed". The rest of ADR-0047 stands.
- **Source:** work item #110

## Decision

- **Tests.** Vitest 5.1.2.
- **One Wrangler.** `@cloudflare/vite-plugin` 1.70.2 depends on exactly Wrangler 4.168.0, the approved pin, so
  4.164.0 is no longer installed. The approved pin does not move.
- **Moved by hand.** Dependabot proposes no version of `wrangler`, `vite` or `@types/bun`. Each moves in a pull request
  of its own, or with Bun for its types. [`docs/deploy.md`](../../deploy.md), "Dependency updates", gives the reason for
  each and when to move it.
- **Own pull requests.** Dependabot's group leaves out `typescript` and `@biomejs/biome`, whose upgrades ADR-0047
  already keeps apart.

## Consequences

- Vite stays at 8.3.8 and Wrangler at 4.168.0, so "Development servers stay on loopback" applies as written.
- A plugin release that depends on another Wrangler brings a second version back; whoever reviews that update decides
  whether to take it.
