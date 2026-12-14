# Carry Journal and Kit Watch

Carry Journal is the public site at carryjournal.com, about everyday carry and travel bags.
Kit Watch is the private app. Both apps share this repository.

## Folders

- [`.github/`](.github/): CI, deployment workflows and repository security settings.
- [`apps/`](apps/): Carry Journal (`web`) and Kit Watch (`kit`) front ends.
- [`content/`](content/): fabric articles and their research notes.
- [`data/`](data/): public bag, fabric, source and airline data.
- [`docs/`](docs/): plans, decisions, writing rules and release notes.
- [`drawings/`](drawings/): bag line drawings and generator code.
- [`e2e/`](e2e/): browser tests.
- [`packages/`](packages/): shared schemas, data pipeline, checks and deployment code.
- [`schema/`](schema/): the catalogue JSON Schema.
- [`tools/`](tools/): airline checking, data validation and drawing tools.
- [`workers/`](workers/): public and private Cloudflare Workers.

## Install and run checks

Use Bun 1.4.2, as pinned in [CI](.github/workflows/ci.yml).
The pre-push hook and the unit tests also need gitleaks 8.30.1 on your PATH.
Run these commands from the repository root:

```sh
npm install -g bun@1.4.2
bun install --frozen-lockfile --ignore-scripts
bun run hooks:install
bun run build
bun run typecheck
bun run lint
bun run test
bun run copy-check
```

The pre-push hook checks the privacy rules before a push.
The copy check reads the built public pages, so build first.

## Plans and decisions

[`docs/brief/`](docs/brief/) holds the plans for both apps.
Start with the [unified brief](docs/brief/unified-brief.md).
[`docs/adr/`](docs/adr/) holds the decision records.

## Licence

Code is MIT; the catalogue data is CC BY 4.0; drawings and written content are all rights reserved. Which
licence covers which path: [`LICENSE-NOTICE.md`](LICENSE-NOTICE.md).
