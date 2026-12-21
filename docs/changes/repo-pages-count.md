No change to the site. The live size check's timing test and the size-budgets test now take their page list from the
build's own page list, so they count every page the site emits, the home page, the directory, the listings and the
journal included, and the size-budgets test holds each page to the HTML budget of its route type in
`packages/deploy/route-budgets.json`.
