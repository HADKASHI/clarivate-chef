/**
 * Makes `el` show `html` by changing only what differs, so focus, typing and half-finished presses survive an update.
 * Elements with a different `data-key` are replaced instead. A field someone is in is left alone, unless it is `free`.
 */
export function morph(el, html, free) {
  const template = document.createElement('template');
  template.innerHTML = html;
  children(el, template.content, free);
}

function children(old, next, free) {
  const wanted = [...next.childNodes];
  wanted.forEach((b, i) => {
    const a = old.childNodes[i];
    if (!a) old.append(b);
    else if (a.nodeName !== b.nodeName || a.dataset?.key !== b.dataset?.key) a.replaceWith(b);
    else if (a.nodeType === Node.TEXT_NODE) {
      if (a.data !== b.data) a.data = b.data;
    } else if (a.nodeType === Node.ELEMENT_NODE && !a.isEqualNode(b)) element(a, b, free);
  });
  while (old.childNodes.length > wanted.length) old.lastChild.remove();
}

function element(a, b, free) {
  if (a === document.activeElement && a !== free && a.matches('input,select')) return;
  const stale = a.tagName === 'INPUT' && a.getAttribute('value') !== b.getAttribute('value');
  const choice = a.tagName === 'SELECT' ? b.value : null;
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  children(a, b, free);
  if (stale) a.value = b.getAttribute('value');
  if (choice != null) a.value = choice;
}
