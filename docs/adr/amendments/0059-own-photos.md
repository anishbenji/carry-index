# Amendment to ADR-0059: storing the owner's photos

- **Status:** Accepted by the owner on 19 Dec 2026.
- **Amends:** [ADR-0059](../0059-photo-storage.md), which photos this repository may list and when to remove them.

Alongside photos from makers with recorded grants, this repository may list photos the owner took
under [amended ADR-0013](0013-own-photos.md). Their rows omit both links and credit Carry Journal.
The files stay in the private repository.

Upload publishes the files. Before upload the owner approves one list in the private pull request
showing each picture, its bag and version, final alt text and caption, and the four files with full
SHA-256 hashes. Immediately before upload check that `carry-journal/` holds every
one of those files and, besides them, only approved files the site still uses.
Verify the hashes of the served files against that list. The public content pull request must match
the same list and only the owner may merge it.

Remove every use of a withdrawn photo from public `main` and the live site before deleting the files
from the photo host. The emergency exception in ADR-0059 also
covers an urgent removal of the owner's photo.
Copies others have saved may remain.
