'use strict';
const reader = $('#reader');
const view = $('.viewport', reader);
const article = $('article', reader);
const pdfPages = Number(reader.dataset.pages);
const read = $('#read');
const slider = $('#position');
const preferences = $('#preferences');
const contents = $('#navigation');
const chapters = $('#chapters');
const marks = $('#bookmarks');
const markButton = $('#bookmark');
const jump = $('#jump');
const input = $('#page-number');
const modes = $('#day-night');
const previous = Number($('.detail').dataset.position);
let anchor = reader.dataset.offset === '' ? null : Number(reader.dataset.offset);
let current = pdfPages ? Math.max(1, Math.round(previous)) : 1;
let total = pdfPages;
let layout;
let ready = false;
let saved = null;
let changing = false;
let saveTimer, messageTimer, opening = 0;
let selectedTab = null;
let activeChapter = null;
let marksFailed = false;
const prefs = {theme:'paper', day:'paper', font:'serif', size:21, spacing:1.7, zoom:100};
try {Object.assign(prefs, JSON.parse(localStorage.getItem('reader-settings')));} catch {}

function tell(message) {
  const status = $('#reader-message');
  status.textContent = message;
  status.hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => status.hidden = true, 2300);
}
reader.addEventListener('saveerror', () => tell('Не удалось сохранить позицию чтения'));

function label(button, text) {
  button.title = text;
  button.setAttribute('aria-label', text);
}

function applyPreferences() {
  reader.dataset.theme = prefs.theme;
  const night = prefs.theme === 'night';
  if (!night) prefs.day = prefs.theme;
  label(modes, night ? 'Дневной режим' : 'Ночной режим');
  $('use', modes).setAttribute('href', night ? '#sun' : '#moon');
  if (pdfPages) article.style.width = article.style.height = prefs.zoom + '%';
  else {
    article.style.fontFamily = prefs.font;
    article.style.fontSize = prefs.size + 'px';
    article.style.lineHeight = prefs.spacing;
  }
  for (const control of $$('input,select', preferences)) control.value = prefs[control.id];
  for (const swatch of $$('button', preferences)) {
    swatch.setAttribute('aria-pressed', swatch.dataset.theme === prefs.theme);
  }
  try {localStorage.setItem('reader-settings', JSON.stringify(prefs));} catch {}
}

function percent(number = current) {
  return pdfPages || total === 1 ? 100 * number / total : 100 * (number - 1) / (total - 1);
}

function save() {
  clearTimeout(saveTimer);
  if (!ready) return;
  const progress = percent();
  saveProgress(pdfPages ? current : progress / 100, progress, pdfPages ? null : anchor);
}

function pageAt(value) {
  return pdfPages ? value : layout.pageOf(value);
}

function pageStart() {
  return pdfPages ? current : layout.firstOffset(current);
}

function showNumber(number) {
  slider.value = number;
  const description = 'Стр. ' + number + ' из ' + total;
  $('#page-count output').textContent = description;
  slider.setAttribute('aria-valuetext', description);
  $('#read-percent').textContent = Math.round(percent(number)) + '%';
}

function displayPage(number, target = null) {
  if (!ready || !reader.open) return;
  current = Math.min(total, Math.max(1, Math.round(number)));
  if (pdfPages) {
    const img = new Image();
    img.alt = 'Страница ' + current;
    img.src = reader.dataset.pdf.replace(/1\/$/, current + '/');
    img.onerror = () => {
      if (img.isConnected) article.textContent = 'Не удалось открыть страницу. Проверьте соединение.';
    };
    article.replaceChildren(img);
    view.scrollTo(0, 0);
  } else {
    layout.show(current);
    anchor = target ?? pageStart();
    activeChapter = null;
    for (const heading of layout.headings) {
      if (heading.offset > anchor && pageAt(heading.offset) > current) break;
      activeChapter = heading;
    }
    $('#current-chapter').textContent = activeChapter?.title || '';
  }
  slider.max = input.max = total;
  slider.disabled = total < 2;
  $('#page-count').disabled = false;
  $('#prev').disabled = current === 1;
  $('#next-page').disabled = current === total;
  showNumber(current);
  refreshMarks();
  if (!contents.hidden) renderTab();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 800);
}

function reflow() {
  if (!ready || !reader.open || pdfPages || !view.clientWidth || !view.clientHeight) return;
  total = layout.measure();
  // Older versions saved only the scroll fraction. Convert it once on first use.
  const number = anchor === null ? 1 + Math.round(previous * (total - 1)) : pageAt(anchor);
  displayPage(number, anchor);
}

function closePanels() {
  for (const panel of $$('aside', reader)) panel.hidden = true;
  for (const trigger of $$('[aria-expanded]', reader)) trigger.setAttribute('aria-expanded', false);
}

function toggle(panel, trigger) {
  const show = panel.hidden;
  closePanels();
  if (!show) return;
  panel.hidden = false;
  trigger.setAttribute('aria-expanded', true);
  if (panel === contents) renderTab();
  if (panel === jump) {
    input.value = current;
    input.focus();
    input.select();
  }
}

function navigate(number, target) {
  closePanels();
  view.focus({preventScroll:true});
  displayPage(number, target);
}

function jumpLink(number, title, offset, active = number === current) {
  const button = document.createElement('button');
  button.className = 'jump-link';
  if (active) button.setAttribute('aria-current', 'page');
  const text = document.createElement('span');
  text.textContent = title;
  const counter = document.createElement('small');
  counter.textContent = 'Стр. ' + number;
  button.append(text, counter);
  button.onclick = () => navigate(number, offset);
  return button;
}

function renderTab() {
  if (!ready) return;
  const hasHeadings = Boolean(layout?.headings.length);
  if (!selectedTab) selectedTab = hasHeadings ? chapters : marks;
  $('#show-chapters').hidden = !hasHeadings;
  for (const tab of [chapters, marks]) {
    tab.hidden = tab !== selectedTab;
    $('#show-' + tab.id).setAttribute('aria-pressed', !tab.hidden);
  }
  if (selectedTab === chapters) {
    const fragment = document.createDocumentFragment();
    for (const heading of layout.headings) {
      fragment.append(jumpLink(pageAt(heading.offset), heading.title, heading.offset, heading === activeChapter));
    }
    chapters.replaceChildren(fragment);
    const active = $('[aria-current]', chapters);
    if (active) active.scrollIntoView({block:'nearest'});
    return;
  }
  marks.replaceChildren();
  if (!saved?.length) {
    const hint = document.createElement('p');
    hint.textContent = saved ? 'Нажмите на значок закладки вверху, чтобы сохранить страницу.' : 'Загружаем закладки…';
    if (marksFailed) {
      hint.textContent = 'Не удалось получить закладки.';
      const retry = document.createElement('button');
      retry.className = 'jump-link';
      retry.textContent = 'Повторить';
      retry.onclick = () => {
        marksFailed = false;
        renderTab();
        loadMarks(opening);
      };
      marks.append(retry);
    }
    marks.prepend(hint);
  }
  for (const offset of saved || []) {
    const row = document.createElement('div');
    const number = pageAt(offset);
    const title = pdfPages ? 'Закладка · ' + Math.round(100 * number / total) + '%' : layout.excerpt(offset);
    const remove = document.createElement('button');
    remove.className = 'square';
    label(remove, 'Удалить закладку на стр. ' + number);
    remove.innerHTML = '<svg><use href="#trash"/></svg>';
    remove.disabled = changing;
    remove.onclick = () => changeMark('remove', offset);
    row.append(jumpLink(number, title, offset), remove);
    marks.append(row);
  }
}

function markedHere() {
  return saved?.find(value => pageAt(value) === current);
}

function refreshMarks() {
  const marked = ready && markedHere() !== undefined;
  markButton.disabled = !ready || saved === null || changing;
  markButton.setAttribute('aria-pressed', marked);
  label(markButton, marked ? 'Убрать закладку' : 'Добавить закладку');
  $('#mark-count').textContent = saved?.length || '';
}

async function getMarks(options = {}) {
  const response = await fetch(reader.dataset.bookmarks, options);
  if (!response.ok || response.redirected) throw new Error('Bookmarks unavailable');
  return (await response.json()).anchors;
}

async function loadMarks(ticket) {
  try {
    const result = await getMarks();
    if (ticket !== opening) return;
    marksFailed = false;
    saved = result;
    refreshMarks();
  } catch {
    if (ticket !== opening) return;
    marksFailed = true;
    tell('Не удалось получить закладки');
  }
  if (!contents.hidden) renderTab();
}

async function changeMark(action, offset) {
  if (changing || saved === null || !ready) return;
  changing = true;
  refreshMarks();
  try {
    const body = new URLSearchParams({
      action, anchor:String(offset), csrfmiddlewaretoken:$('[name=csrfmiddlewaretoken]').value,
    });
    saved = await getMarks({method:'POST', body});
    tell(action === 'add' ? 'Закладка добавлена' : 'Закладка удалена');
  } catch {
    tell('Закладки не изменены. Проверьте соединение.');
  } finally {
    changing = false;
    refreshMarks();
    if (!contents.hidden) renderTab();
  }
}

async function openBook() {
  const ticket = ++opening;
  ready = false;
  saved = null;
  marksFailed = false;
  reader.classList.toggle('pdf', Boolean(pdfPages));
  reader.showModal();
  applyPreferences();
  view.focus();
  refreshMarks();
  loadMarks(ticket);
  if (!pdfPages && !layout) {
    article.textContent = 'Открываем книгу…';
    try {
      const response = await fetch(reader.dataset.text);
      if (!response.ok || response.redirected) throw new Error();
      const rows = await response.json();
      if (ticket !== opening || !reader.open) return;
      layout = new TextPages(view, article, rows);
    } catch {
      if (ticket === opening) article.textContent = 'Книга недоступна. Проверьте подключение и обновите страницу.';
      return;
    }
  }
  ready = true;
  if (pdfPages) displayPage(current);
  else reflow();
}

read.onclick = openBook;
reader.onclose = () => {
  closePanels();
  $('#reader-message').hidden = true;
  save();
  if (ready) read.lastChild.textContent = percent() > 0 ? ' Продолжить · ' + Math.round(percent()) + '%' : ' Читать';
  ready = false;
};
$('#toc').onclick = e => toggle(contents, e.currentTarget);
$('#show-chapters').onclick = () => {selectedTab = chapters; renderTab();};
$('#show-bookmarks').onclick = () => {selectedTab = marks; renderTab();};
markButton.onclick = () => {
  closePanels();
  const existing = markedHere();
  if (existing !== undefined) changeMark('remove', existing);
  else changeMark('add', pageStart());
};
modes.onclick = () => {
  closePanels();
  prefs.theme = prefs.theme === 'night' ? prefs.day : 'night';
  applyPreferences();
};
$('#type').onclick = e => toggle(preferences, e.currentTarget);
preferences.oninput = e => {
  prefs[e.target.id] = e.target.value;
  applyPreferences();
  reflow();
};
for (const button of $$('button', preferences)) button.onclick = () => {
  prefs.theme = button.dataset.theme;
  applyPreferences();
};
$('#page-count').onclick = e => toggle(jump, e.currentTarget);
$('form', jump).onsubmit = e => {
  e.preventDefault();
  navigate(Number(input.value));
};
$('#prev').onclick = () => navigate(current - 1);
$('#next-page').onclick = () => navigate(current + 1);
slider.oninput = () => showNumber(Number(slider.value));
slider.onchange = () => {closePanels(); displayPage(Number(slider.value));};
view.onclick = closePanels;
reader.onkeydown = e => {
  if (e.key === 'Escape' && $('aside:not([hidden])', reader)) {
    e.preventDefault();
    closePanels();
    view.focus();
    return;
  }
  if (e.target.matches('input,select') || !ready) return;
  if (['ArrowLeft','ArrowRight','PageUp','PageDown'].includes(e.key)) {
    e.preventDefault();
    navigate(current + (['ArrowLeft','PageUp'].includes(e.key) ? -1 : 1));
  }
};

let touch;
view.addEventListener('touchstart', e => {
  touch = e.touches.length === 1 ? e.touches[0] : null;
}, {passive:true});
view.addEventListener('touchend', e => {
  if (!touch || (pdfPages && prefs.zoom > 100) || window.getSelection()?.toString()) return;
  const dx = e.changedTouches[0].clientX - touch.clientX;
  const dy = e.changedTouches[0].clientY - touch.clientY;
  if (Math.abs(dx) > Math.max(45, 1.5 * Math.abs(dy))) navigate(current + (dx < 0 ? 1 : -1));
  touch = null;
}, {passive:true});
let lastWheel = 0;
view.addEventListener('wheel', e => {
  if (pdfPages || e.ctrlKey || !ready) return;
  e.preventDefault();
  const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (Math.abs(delta) < 3) return;
  const now = performance.now();
  if (now - lastWheel > 280) navigate(current + Math.sign(delta));
  lastWheel = now;
}, {passive:false});
new ResizeObserver(reflow).observe(view);
window.addEventListener('pagehide', () => {if (reader.open) save();});
document.addEventListener('visibilitychange', () => {if (document.hidden && reader.open) save();});
