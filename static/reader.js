'use strict';
const reader = $('#reader');
const view = $('.viewport', reader);
const page = $('article', reader);
const pages = Number(reader.dataset.pages);
const slider = $('#position');
const chapters = $('#chapters');
const preferences = $('#preferences');
const read = $('#read');
let position = Number($('.detail').dataset.position) || (pages ? 1 : 0);
let loaded = false;
let saveTimer;
let prefs = {theme:'sand', font:'serif', size:21, spacing:1.7, zoom:100};
try {Object.assign(prefs, JSON.parse(localStorage.getItem('reader-settings')));} catch {}

function apply() {
  reader.dataset.theme = prefs.theme;
  page.style.fontFamily = prefs.font;
  page.style.fontSize = prefs.size + 'px';
  page.style.lineHeight = prefs.spacing;
  if (pages) page.style.width = page.style.height = prefs.zoom + '%';
  for (const input of $$('input,select', preferences)) input.value = prefs[input.id];
  for (const swatch of $$('button', preferences)) swatch.setAttribute('aria-pressed', swatch.dataset.theme === prefs.theme);
  try {localStorage.setItem('reader-settings', JSON.stringify(prefs));} catch {}
}
function percent() {
  return pages ? 100 * position / pages : position * 100;
}
function save() {
  clearTimeout(saveTimer);
  if (loaded) saveProgress(position, percent());
}
function update() {
  slider.value = pages ? position : percent();
  $('output', reader).textContent = pages ? position + ' / ' + pages : Math.round(percent()) + '%';
  $('#prev').disabled = position <= (pages ? 1 : 0);
  $('#next-page').disabled = position >= (pages || 1);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 900);
}
function extent() {return view.scrollHeight - view.clientHeight;}
function go(value) {
  if (pages) {
    position = Math.max(1, Math.min(pages, Math.round(value)));
    const img = new Image();
    img.alt = 'Страница ' + position;
    img.src = reader.dataset.pdf.replace(/1\/$/, position + '/');
    img.onerror = () => {if (img.isConnected) page.textContent = 'Не удалось открыть страницу. Проверьте соединение.';};
    page.replaceChildren(img);
    view.scrollTo(0, 0);
  } else {
    position = Math.min(1, Math.max(0, value));
    view.scrollTop = position * extent();
  }
  update();
}
function flip(delta) {
  if (pages) go(position + delta);
  else view.scrollBy(0, delta * Math.max(40, view.clientHeight - prefs.size * prefs.spacing * 1.5));
}
function closePanels() {chapters.hidden = preferences.hidden = true;}
function toggle(panel) {
  const show = panel.hidden;
  closePanels();
  panel.hidden = !show;
}
async function openBook() {
  reader.showModal();
  document.body.classList.add('reading');
  apply();
  view.focus();
  if (pages) {
    reader.classList.add('pdf');
    slider.min = 1;
    slider.max = pages;
    slider.step = 1;
  } else if (!loaded) {
    page.textContent = 'Открываем книгу…';
    try {
      const response = await fetch(reader.dataset.text);
      const rows = await response.json();
      const content = document.createDocumentFragment();
      chapters.replaceChildren();
      for (const [kind, text] of rows) {
        const block = document.createElement(kind === 'h' ? 'h2' : 'p');
        block.textContent = text;
        content.append(block);
        if (kind === 'h') {
          const link = document.createElement('button');
          link.textContent = text;
          link.onclick = () => {closePanels(); view.scrollTop = block.offsetTop - 15; view.focus();};
          chapters.append(link);
        }
      }
      $('#toc').hidden = !chapters.childElementCount;
      page.replaceChildren(content);
    } catch {
      page.textContent = 'Книга недоступна. Проверьте подключение и обновите страницу.';
      return;
    }
  }
  loaded = true;
  if (reader.open) go(position);
}
read.onclick = openBook;
reader.onclose = () => {
  closePanels();
  document.body.classList.remove('reading');
  save();
  if (loaded) read.lastChild.textContent = percent() > 0 ? ' Продолжить · ' + Math.round(percent()) + '%' : ' Читать';
};
$('#toc').onclick = () => toggle(chapters);
$('#type').onclick = () => toggle(preferences);
view.onclick = closePanels;
preferences.oninput = e => {
  prefs[e.target.id] = e.target.value;
  apply();
  if (!pages) go(position);
};
for (const button of $$('button', preferences)) button.onclick = () => {
  prefs.theme = button.dataset.theme;
  apply();
};
$('#prev').onclick = () => flip(-1);
$('#next-page').onclick = () => flip(1);
slider.oninput = () => {
  if (pages) $('output', reader).textContent = slider.value + ' / ' + pages;
  else go(Number(slider.value) / 100);
};
slider.onchange = () => {if (pages) go(Number(slider.value));};
view.onscroll = () => {
  if (!pages && loaded && reader.open) {
    position = extent() > 0 ? Math.min(1, Math.max(0, view.scrollTop / extent())) : 0;
    update();
  }
};
reader.onkeydown = e => {
  if (e.target.matches('input,select')) return;
  if (e.key === 'Escape' && (!preferences.hidden || !chapters.hidden)) {e.preventDefault(); closePanels();}
  if (['ArrowLeft','ArrowRight','PageUp','PageDown'].includes(e.key)) {
    e.preventDefault();
    flip(['ArrowLeft','PageUp'].includes(e.key) ? -1 : 1);
  }
};
window.addEventListener('pagehide', () => {if (reader.open) save();});
document.addEventListener('visibilitychange', () => {if (document.hidden && reader.open) save();});
