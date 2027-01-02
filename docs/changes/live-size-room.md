No change to the site. The check of every live page after a deploy now has room for at least 1,150 pages instead of 720.
Every page is still checked in both encodings, with as many requests at once as before. When a slow first round
takes more than 90 seconds, each old copy seen before then and each reply that timed out is asked for once more. The
step may now take six minutes instead of four.
