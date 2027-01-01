# 0056: Addresses

**Decision.**

- **A published address never stops working.** `data/published-addresses.json` lists them all, and the build and the deploy check each one. A retired address forwards to
  its replacement. The one exception is an address that was new in a merge that an undo takes back.
- **A bag is always at `/bags/<slug>`,** whatever its type, and keeps that address when its type changes. A thing that isn't a bag will be at `/gear/<item>`.
- `/bags` finds every live bag, in short rows.
- **New addresses follow one rule:** a type gets a short address with its first live bag, and a type or a fabric gets a list page once it has enough bags
  ([how many](../public-site.md#pages-and-addresses)). Similar types may share one. Page numbers follow the bag count.
- A fabric note that no longer fits its size limit moves its makers' list to `/fabrics/<id>-makers`. That list goes on to
  `/fabrics/<id>-makers/page/N` [by the number of bags](../public-site.md#makers-pages). A further number needs no new yes.
- There is no page per airline.
- **Any other new list or address needs the owner's yes.**

**Why.** Old links and bookmarks keep working. Thin pages, such as one per airline, help nobody.
