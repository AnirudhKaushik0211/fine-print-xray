'use strict';
// A tiny DOM stand-in for view tests: elements, text nodes, attributes, classList, listeners, querySelector by attribute or id, and a text-node tree walker.
// Enough for the textContent-only views in js/ui; it has no innerHTML on purpose (assigning it would not render anything, so a test would notice).
class TextNode {
  constructor(s) { this.nodeType = 3; this.nodeValue = String(s); this.parentNode = null; }
  get textContent() { return this.nodeValue; }
}
class El {
  constructor(tag) {
    this.nodeType = 1; this.tagName = String(tag).toUpperCase(); this.childNodes = []; this.parentNode = null; this.attrs = {}; this.handlers = {};
    this.hidden = false; this.className = ''; this.value = ''; this.disabled = false; this.id = '';
    const self = this;
    this.classList = {
      add(c) { const a = self.className.split(/\s+/).filter(Boolean); if (a.indexOf(c) < 0) a.push(c); self.className = a.join(' '); },
      remove(c) { self.className = self.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
      contains(c) { return self.className.split(/\s+/).indexOf(c) >= 0; }
    };
    this.scrolled = 0;
  }
  get firstChild() { return this.childNodes[0] || null; }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  appendChild(n) { if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); return n; }
  removeChild(n) { const i = this.childNodes.indexOf(n); if (i >= 0) this.childNodes.splice(i, 1); n.parentNode = null; return n; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(s) { this.childNodes.forEach((c) => { c.parentNode = null; }); this.childNodes = []; if (s !== '' && s !== null && s !== undefined) this.appendChild(new TextNode(s)); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); }
  dispatch(t, ev) { (this.handlers[t] || []).forEach((f) => f(ev || { key: '', preventDefault() {} })); }
  click() { this.dispatch('click'); }
  scrollIntoView() { this.scrolled++; }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  all() { const out = []; this.childNodes.forEach((c) => { if (c.nodeType === 1) { out.push(c); c.all().forEach((x) => out.push(x)); } }); return out; }
  matches(sel) {
    const m = /^\[([\w-]+)="([^"]*)"\]$/.exec(sel);
    if (m) return this.getAttribute(m[1]) === m[2];
    if (sel[0] === '#') return this.id === sel.slice(1);
    if (sel[0] === '.') return this.classList.contains(sel.slice(1));
    return this.tagName === sel.toUpperCase();
  }
  querySelector(sel) { return this.all().filter((e) => e.matches(sel))[0] || null; }
  querySelectorAll(sel) { return this.all().filter((e) => e.matches(sel)); }
}
function makeDocument() {
  const body = new El('body');
  const doc = {
    body,
    createElement: (t) => new El(t),
    createTextNode: (s) => new TextNode(s),
    getElementById: (id) => body.all().filter((e) => e.id === id)[0] || null,
    querySelector: (sel) => body.querySelector(sel),
    createTreeWalker(root) {
      const nodes = [];
      (function walk(n) { n.childNodes.forEach((c) => { if (c.nodeType === 3) nodes.push(c); else walk(c); }); })(root);
      let i = 0;
      return { nextNode: () => nodes[i++] || null };
    }
  };
  return doc;
}
// Loads browser UMD/IIFE sources into one sandbox (self === the sandbox) and returns it; FPX is sandbox.FPX.
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
function loadBrowser(files, extra) {
  const document = makeDocument();
  const timers = [];
  const sandbox = Object.assign({ document, NodeFilter: { SHOW_TEXT: 4 }, console, setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, timers }, extra || {});
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  files.forEach((f) => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8'), sandbox, { filename: f }));
  return sandbox;
}
module.exports = { El, TextNode, makeDocument, loadBrowser };
