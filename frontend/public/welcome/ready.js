// Runs before the first paint, so that the page only moves for people who like it to.
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) document.documentElement.classList.add("motion");
