/**
 * Keeps Chromium drawing in tests. Without a GPU, Chromium's workers can finish a tile in a background job and never
 * wake the job that puts it on screen (reported as crbug.com/590693531). The page then draws nothing more: scripts
 * still answer, but a click waits for a "stable" element until the time limit, and a later scroll or resize can block
 * the page for good. This switch leaves those background jobs unstarted. The full Chromium in its new headless mode
 * stops in the same way. A file's own `launchOptions` replace the ones in playwright.config.ts, which writes
 * the same switch out, so each repeats it.
 */
export const KEEP_DRAWING = "--disable-best-effort-tasks";
