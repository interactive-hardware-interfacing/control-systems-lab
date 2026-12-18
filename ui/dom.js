// SPDX-License-Identifier: GPL-2.0-only
// Tiny DOM helpers: h() for HTML, s() for SVG, and morphChildren() to update the page in place.

const SVG_NS = 'http://www.w3.org/2000/svg';

// Event handlers go through one listener per event type, which looks up the current handler on the
// element. When morphChildren() keeps an element, it swaps in the new handlers, so they always see
// the latest state.
function listen(el, type, fn) {
  (el.__on ||= {})[type] = fn;
  el.__bound ||= new Set();
  if (!el.__bound.has(type)) {
    el.__bound.add(type);
    el.addEventListener(type, e => el.__on[type]?.call(el, e));
  }
}

/** Add an event handler that survives morphChildren() (use instead of addEventListener). */
export function on(el, type, fn) { listen(el, type, fn); return el; }

function apply(el, props, isSvg) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.setAttribute('class', Array.isArray(v) ? v.filter(Boolean).join(' ') : v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') listen(el, k.slice(2).toLowerCase(), v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (!isSvg && (k === 'value' || k === 'checked')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  apply(el, props, false);
  append(el, children);
  return el;
}

export function s(tag, props, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  apply(el, props, true);
  append(el, children);
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

// ---------- Updating in place ----------
// Tabs redraw from scratch on every change. Swapping in the new elements would end a slider drag
// at its first step and lose focus, so instead the new tree is copied onto the old one: elements of
// the same tag in the same place are kept and only their attributes, values, text and handlers
// change. An element marked data-fresh (one whose code attaches its own listeners or keeps a
// reference to itself) is always replaced, as is one whose data-key differs.
export function morphChildren(target, source) {
  const olds = [...target.childNodes], news = [...source.childNodes];
  news.forEach((n, i) => (i < olds.length ? morph(olds[i], n) : target.appendChild(n)));
  for (let i = news.length; i < olds.length; i++) olds[i].remove();
}

function morph(a, b) {
  const sameKind = a.nodeType === b.nodeType && a.nodeName === b.nodeName && a.namespaceURI === b.namespaceURI;
  if (!sameKind || (b.nodeType === 1 && (b.hasAttribute('data-fresh') || a.getAttribute('data-key') !== b.getAttribute('data-key')))) {
    a.replaceWith(b);
    return;
  }
  if (b.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  a.__on = b.__on || {};
  for (const type of Object.keys(a.__on)) listen(a, type, a.__on[type]);
  morphChildren(a, b);
  // Never overwrite what someone is typing: a redraw while a field has focus (for example from a
  // running animation) would otherwise put the old value back between keystrokes.
  const typing = a === document.activeElement && a.type !== 'range' && a.type !== 'checkbox' && a.type !== 'radio';
  if (a.nodeName === 'INPUT') {
    if (a.type === 'checkbox' || a.type === 'radio') a.checked = b.checked;
    else if (!typing && a.value !== b.value) a.value = b.value;
  } else if (!typing && (a.nodeName === 'SELECT' || a.nodeName === 'TEXTAREA') && a.value !== b.value) a.value = b.value;
}

export function download(filename, text, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

export function toCSV(rows) {
  return rows.map(r => r.map(v => {
    const t = String(v ?? '');
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  }).join(',')).join('\n') + '\n';
}
