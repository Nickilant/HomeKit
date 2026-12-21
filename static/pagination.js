'use strict';

// A column is one screen. Store positions in the joined text (UTF-16, as
// used by DOM Range), so that a different column width keeps the same words.
class TextPages {
  constructor(view, article, rows) {
    this.view = view;
    this.article = article;
    this.headings = [];
    this.blocks = [];
    this.length = 0;
    this.range = document.createRange();
    const content = document.createDocumentFragment();
    for (const [kind, text] of rows) {
      if (!text) continue;
      const block = document.createElement(kind === 'h' ? 'h2' : 'p');
      block.textContent = text;
      content.append(block);
      if (kind === 'h') this.headings.push({offset:this.length, title:text});
      this.blocks.push({offset:this.length, node:block.firstChild});
      this.length += text.length;
    }
    if (!this.length) throw new Error('Empty book');
    article.replaceChildren(content);
  }

  measure() {
    // Round the width once to avoid subpixel drift in long books.
    const width = this.view.clientWidth;
    this.article.style.width = width + 'px';
    this.stride = width + parseFloat(getComputedStyle(this.article).columnGap);
    this.count = Math.max(1, Math.round((this.article.scrollWidth - width) / this.stride) + 1);
    this.starts = new Map([[1, 0]]);
    return this.count;
  }

  blockIndex(offset) {
    let lo = 0, hi = this.blocks.length;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (this.blocks[mid].offset <= offset) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  pageOf(offset) {
    offset = Math.max(0, Math.min(this.length - 1, offset));
    const block = this.blocks[this.blockIndex(offset)];
    const i = offset - block.offset;
    this.range.setStart(block.node, i);
    this.range.setEnd(block.node, i + 1);
    const rect = this.range.getClientRects()[0] || block.node.parentElement.getBoundingClientRect();
    const x = rect.left - this.article.getBoundingClientRect().left;
    return Math.max(1, Math.min(this.count, 1 + Math.floor((x + 1) / this.stride)));
  }

  firstOffset(number) {
    if (this.starts.has(number)) return this.starts.get(number);
    // Locate the first visible character even when one paragraph spans pages.
    let lo = 0, hi = this.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (this.pageOf(mid) < number) lo = mid + 1;
      else hi = mid;
    }
    this.starts.set(number, lo);
    return lo;
  }

  excerpt(offset) {
    const i = this.blockIndex(offset);
    const block = this.blocks[i];
    let text = block.node.data.slice(offset - block.offset, offset - block.offset + 100);
    if (text.length < 50 && this.blocks[i + 1]) text += ' ' + this.blocks[i + 1].node.data.slice(0, 100);
    return text.trim().slice(0, 96);
  }

  show(number) {
    this.view.scrollLeft = (number - 1) * this.stride;
  }
}
