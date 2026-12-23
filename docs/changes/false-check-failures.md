No change to the site. The speed check now prints the figures of every page load, so a failure can be traced to the load
behind it. After a deploy, the live check waits until each measured page and the files it names arrive with this build's
content and headers before it measures them, for 90 seconds at most. When a browser test fails, the error file it leaves is
kept for 7 days. No limit was loosened.
