# 0054: A bag's record

**Decision.**

- **One file per bag** in `data/bags/`. Each size is its own bag, and each fabric its own version.
- **A label belongs to the version it is true of:** discontinued, limited, a feature, a colour. A bag is discontinued only when all its versions are.
- **A bag opens on the first of its versions in this order:** on sale before discontinued, regular before limited edition, with a photo before
  without, then the lightest. Its rank and shown weight come from its lightest version on sale.
- **One set of drawings per bag.** The exceptions are a version that looks different, the size a bag expands to, and a bag's other states, such as worn as a backpack
  ([their rules](../public-site.md#drawings)).
- **Every live bag has** a name, maker, price, figures, a source link, a short description and drawings. Missing photos never hold it back.
- The owner chooses the bags on the home page by hand.

**Why.** Readers must not think a bag is gone when one colour is, and the price shown first should be one they can pay.
