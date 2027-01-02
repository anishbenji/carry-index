No change to the site. A deploy now waits up to 25 minutes for the full checks of its commit to pass, instead of 15.
Three deploys had stopped because checks that went on to pass took longer than that. A failed check still stops the
deploy at once.
