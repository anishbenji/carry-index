No change to the site. Pull requests and pushes to `main` now have to pass the trace-based page speed check, which
judges load time and blocking time; Lighthouse runs once per page there and judges every other budget, and the
pull request's base is no longer built for a speed comparison. The live check after a deploy is unchanged.
