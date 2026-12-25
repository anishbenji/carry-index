No change to the site. The browser tests start Chromium with a switch that avoids a fault in Chromium itself, where a
page on a machine without a graphics card can stop drawing and a test then waits until its time limit.
The check of the browser test list also makes that list once instead of twice.
