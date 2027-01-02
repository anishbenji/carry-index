No change to the site. The checks now try the Bun download up to five times, 25 seconds apart, instead of three times
five seconds apart, so a refusal from GitHub's release downloads that lasts up to about a minute and a half no longer
fails a whole run. Quick refusals use up all five tries in about 100 seconds, so a longer outage still fails.
