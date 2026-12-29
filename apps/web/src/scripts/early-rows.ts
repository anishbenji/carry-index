/**
 * The inline script of a numbered page of `/bags`. On an address with filters or a sort (`data-q`, set by the boot
 * snippet), the first list shown needs the other pages' rows, so they are asked for while this page still arrives. A
 * preload would do in Chromium, but WebKit asks again for what a preload brought. `other-pages.ts` takes the requests
 * from `window.early`.
 */
export const EARLY_ROWS =
  'if(document.documentElement.dataset.q){early={};for(let u of document.currentScript.dataset.early.split(" ")){let x=early[u]=new XMLHttpRequest;x.open("GET",u);x.responseType="document";x.send()}}';
