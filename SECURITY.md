# Security policy

## Scope

- The public site, [carryjournal.com](https://carryjournal.com), including its response headers and the files it
  serves.
- The code in this repository, including the deploy gate (`packages/deploy`) that checks every build before it is
  published.

Reports about third-party services the site links to, or about the makers' own sites, are out of scope.

## How to report

Report a vulnerability privately through GitHub's private vulnerability reporting:
[open a report](https://github.com/anishbenji/carry-index/security/advisories/new). If you cannot use GitHub, email
the site's public contact address, hello@carryjournal.com. Please do not open a public issue or pull request for a
security problem.

## What to include

- What the problem is and what an attacker could do with it.
- The URL, file or commit it affects.
- Steps to reproduce it, or a proof of concept.
- Anything you know about how to fix it.

Please test only against the public site and your own copy of the code, do not degrade the site for other visitors,
and do not access data that is not yours.

## What to expect

There is no bug bounty. Reports are read and answered as soon as practical, and you will be told when a fix is
published. Public fix notes credit reports anonymously by role ("a security researcher"), never by name.

The site's [`/.well-known/security.txt`](https://carryjournal.com/.well-known/security.txt) lists both contacts, in
that order, and points here.
