### Changed

- An unknown address outside `/bags/` that ends like one of the site's own files, such as `/drawings/none.svg`, shows the
  "not found" page without its styling. Its text and links still work.

### Security

- Bag pages and the other pages each have their own list of allowed styles and scripts, and drawings, icons and other
  files may load nothing.
