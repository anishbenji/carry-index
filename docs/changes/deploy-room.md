No change to the site. A deploy now waits up to 25 minutes for the full checks of its commit to pass, instead of 15.
Three deploys had stopped because checks that went on to pass took longer than that. A failed check still stops the
deploy at once. The check of every live page after a deploy now has room for at least 1,150 pages instead of 720, and
may take six minutes instead of four. Every page is still checked in both encodings. When a slow first round takes more
than 90 seconds, each old copy seen before then and each reply that timed out is asked for once more.
