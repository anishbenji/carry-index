# ADR-0059: Photos live in a private repository and their own Worker

- **Status:** Proposed (the owner agreed to it on 2026-12-11). Accepted when the owner merges the pull request that
  carries it.
- **Date:** 2026-12-11
- **Leaves standing:** [ADR-0013](0013-photos-at-launch.md) (no photo without recorded permission) and the site's
  allow-list, which still refuses photo files; [ADR-0049](0049-privacy-wall-seal.md) still governs this repository's
  own Workers
- **Source:** the owner's decisions of 11 Dec 2026

(0058 is skipped: an unadopted draft already uses it.)

## Context

Makers allow their photos on the site; whether that covers a public repository is unclear, and its history keeps them
for good. The site uses no paid storage. Photos will arrive with every new bag.

## Decision

- Prepared photos, and the tool that makes them, live in a private GitHub repository.
- An assets-only Worker, `carry-journal-photos`, serves them at `carryjournal.com/photos/*` with the site's security
  headers and Cloudflare's default caching.
- A merge in the private repository publishes. Its one secret is a Cloudflare account token with the Editor role on that
  Worker only. The public repository holds no new credential.
- No real Kit Watch data enters this Cloudflare account until it is kept apart from the account's deploy tokens, in a
  way the owner has accepted. The [ADR-0011 amendment](amendments/0011-kit-import.md) carries this too.
- A new bag's photos are uploaded before its page is published. A bag never waits for photos.
- This repository holds each photo's name, credit, source, alt text and SHA-256, only for makers whose permission is
  recorded as `granted`.
- A script fetches every listed photo without credentials. CI runs it on pull requests that change bag rows, permissions
  or the check; `deploy-public` runs it after the deploy. One missing or different photo fails that run.

## Consequences

- A maker's yes need cover only the site.
- A photo is deleted only once the live site no longer uses it, unless a permission is withdrawn in an emergency.
- A withdrawn photo stops being served; Cloudflare's old versions and private history may keep it. The photos Worker
  rolls forward, never back.
- A photo fault turns the deploy run red but holds up no change outside those CI checks; removing the affected rows clears it.
- The check cannot see a file that is served but not listed.

## Why

It keeps makers' photos out of public history without a paid service. Publishing by hand would not last once every new
bag brings photos.
