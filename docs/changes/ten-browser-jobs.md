No change to the site. The browser tests now run in ten parts at once instead of eight, so the full checks finish sooner. Each part may
take 30 minutes instead of 20, and a deploy waits up to 45 minutes for the checks of its commit instead of 25. Every test still
runs, and no page limit changes. The checks now show a warning when one of their jobs takes more than 16 minutes.
