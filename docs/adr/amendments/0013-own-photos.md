# Amendment to ADR-0013: photos the owner took

- **Status:** Accepted by the owner on 19 Dec 2026.
- **Amends:** [ADR-0013](../0013-photos-at-launch.md), permission to publish.

A photo the owner took may appear on any bag page without the maker's permission. Only those photos
belong in `carry-journal/`. Editing someone else's photo never qualifies it. Maker photos still need
a recorded grant from the brand or collaborator that supplied them.

The folder identifies the photographer to the build, so the owner checks authorship before upload.
The owner approves one list in the private pull request showing each picture, its bag and version,
final alt text and caption, and all four files with full SHA-256 hashes. Just before upload the reserved
folder must contain every file on this list and, besides them, only approved files the site still uses.
Check the served hashes against the list. Only the owner merges the matching public content pull request.

Uploading publishes the photo. To withdraw it, remove every use from public `main` and the live site
before removing the files from the host. The [ADR-0059 emergency exception](0059-own-photos.md) still applies.
