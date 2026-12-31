# 0059: Photos

**Decision.**

- **Every photo has a recorded right to use it:** the maker's written permission, or the owner took it. The build stops on one without.
- Photos live in a private repository, and a separate files-only Worker serves them at `carryjournal.com/photos/*`. This repository
  holds each photo's name, credit, source, description and SHA-256 only.
- A new bag's photos are uploaded before its page is published. **A bag never waits for photos.**
- A check fetches every listed photo after each deploy, and on a pull request that changes a bag, a permission or the check. A missing or different photo fails
  that run.
- A photo is deleted only once the live site no longer uses it, unless its permission is withdrawn. The photos Worker rolls forward, never back.
- **Rows for the owner's own photos are merged by the owner.** The owner approves their list in the private repository first.

**Why.** Makers' photos stay out of public history, and a permission need cover only the site. Cloudflare's old versions and the private history may still
hold a withdrawn photo.
