'use strict';
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(console.warn);
let installEvent;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installEvent = event;
});
function installed() {
  $$('[data-install]').forEach(button => button.hidden = true);
}
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) installed();
window.addEventListener('appinstalled', installed);
$$('[data-install]').forEach(button => button.onclick = async () => {
  if (installEvent) {
    await installEvent.prompt();
    installEvent = null;
  } else {
    $('#insecure').hidden = window.isSecureContext;
    $('#install-help').showModal();
  }
});
$$('[data-open]').forEach(button => button.onclick = () => document.getElementById(button.dataset.open).showModal());
$$('[data-close]').forEach(button => button.onclick = () => button.closest('dialog').close());
document.addEventListener('click', event => {
  const dropdown = $('.dropdown');
  if (dropdown && !event.target.closest('summary')) dropdown.open = false;
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('.dropdown')) $('.dropdown').open = false;
});
setTimeout(() => $$('.toast').forEach(el => el.remove()), 3500);
if ($('.filters')) {
  const search = $('.search input');
  document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey ||
        event.target.matches('input,select,textarea,[contenteditable]') || $('dialog[open]')) return;
    event.preventDefault();
    search.focus();
    search.select();
  });
  $('.genres select').onchange = () => $('.filters').requestSubmit();
  $('.search input').onsearch = event => {
    if (!event.target.value) $('.filters').requestSubmit();
  };
}

function saveProgress(position, percent, offset = null) {
  const body = new URLSearchParams({
    position: String(position), percent: String(Math.round(percent)),
    csrfmiddlewaretoken: $('[name=csrfmiddlewaretoken]').value,
  });
  if (offset !== null) body.set('offset', String(offset));
  fetch($('.detail').dataset.save, {method: 'POST', body, keepalive: true}).then(response => {
    if (!response.ok || response.redirected) throw new Error('session');
  }).catch(() => {
    if ($('#reader[open]')) {
      $('#reader').dispatchEvent(new Event('saveerror'));
      return;
    }
    if ($('.toast')) return;
    const warning = document.createElement('div');
    warning.className = 'toast';
    warning.textContent = 'Прогресс не сохранён. Проверьте соединение и обновите страницу.';
    document.body.append(warning);
    setTimeout(() => warning.remove(), 5000);
  });
}

const form = $('#upload');
if (form) {
  const {source, cover, tags} = form.elements;
  const title = form.elements.namedItem('title');
  if (source) source.onchange = () => {
    if (!source.files.length) return;
    const name = source.files[0].name;
    $('#filename').textContent = name;
    if (!title.value || title.value === title.dataset.auto) {
      title.value = title.dataset.auto = name.replace(/\.[^.]+$/, '').slice(0, 180);
    }
  };
  cover.onchange = () => {
    if (!cover.files.length) return;
    const preview = $('#preview');
    if (preview.src.startsWith('blob:')) URL.revokeObjectURL(preview.src);
    preview.src = URL.createObjectURL(cover.files[0]);
    preview.hidden = false;
  };
  $$('.suggestions button').forEach(button => button.onclick = () => {
    const list = tags.value.split(',').map(t => t.trim()).filter(Boolean);
    if (!list.some(t => t.toLowerCase() === button.textContent.toLowerCase())) list.push(button.textContent);
    tags.value = list.join(', ');
  });
  form.onsubmit = event => {
    event.preventDefault();
    const xhr = new XMLHttpRequest();
    const submit = $('button[type=submit]', form);
    const cancel = $('#cancel');
    const status = $('#uploading p');
    const bar = $('#uploading progress');
    const showError = message => {
      $('#errors').textContent = message;
      $('#uploading').hidden = cancel.hidden = true;
      submit.disabled = false;
    };
    $('#errors').textContent = '';
    $('#uploading').hidden = cancel.hidden = false;
    submit.disabled = true;
    status.textContent = 'Загрузка…';
    bar.value = 0;
    xhr.open('POST', location.href);
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    xhr.responseType = 'json';
    xhr.upload.onprogress = e => {
      if (!e.lengthComputable) return;
      bar.value = 100 * e.loaded / e.total;
      status.textContent = e.loaded === e.total ? 'Сохраняем файлы…' : 'Загрузка · ' + Math.floor(bar.value) + '%';
      cancel.hidden = e.loaded === e.total;
    };
    cancel.onclick = () => xhr.abort();
    xhr.onabort = () => showError('Загрузка отменена.');
    xhr.onerror = () => showError('Нет связи с сервером. Повторите загрузку.');
    xhr.onload = () => {
      if (xhr.response?.url) location.assign(xhr.response.url);
      else if (xhr.response?.errors) showError(Object.values(xhr.response.errors).flat().join(' '));
      else if ([401, 403].includes(xhr.status)) showError('Обновите страницу и повторите загрузку.');
      else if (xhr.status === 413) showError('Файл слишком большой.');
      else showError('Не удалось сохранить файл. Проверьте свободное место на сервере.');
    };
    xhr.send(new FormData(form));
  };
}
