'use strict';
if ($('[data-processing]')) setTimeout(() => location.reload(), 10000);

const player = $('#player');
if (player) {
  const video = $('video', player);
  const seek = $('.seek', player);
  const volume = $('.volume', player);
  const big = $('.bigplay', player);
  const resume = Number($('.detail').dataset.position);
  let hideTimer;
  let lastSave = 0;
  const clock = seconds => {
    const n = Math.floor(seconds || 0);
    const h = Math.floor(n / 3600);
    const m = Math.floor(n / 60) % 60;
    const pad = v => String(v).padStart(2, '0');
    return (h ? h + ':' + pad(m) : m) + ':' + pad(n % 60);
  };
  function reveal() {
    clearTimeout(hideTimer);
    player.classList.remove('idle');
    if (!video.paused) hideTimer = setTimeout(() => player.classList.add('idle'), 3200);
  }
  function save() {
    if (!(video.duration > 0 && Number.isFinite(video.duration))) return;
    lastSave = Date.now();
    saveProgress(video.ended ? 0 : video.currentTime, 100 * video.currentTime / video.duration);
  }
  function refresh() {
    if (!Number.isFinite(video.duration)) return;
    seek.max = video.duration;
    seek.value = video.currentTime;
    seek.style.setProperty('--fill', video.currentTime * 100 / video.duration + '%');
    $('output', player).textContent = clock(video.currentTime) + ' / ' + clock(video.duration);
    if (!video.paused && Date.now() - lastSave >= 10000) save();
  }
  function metadata() {
    if (resume && resume < video.duration - 1) video.currentTime = resume;
    refresh();
  }
  if (video.readyState >= 1) metadata();
  else video.addEventListener('loadedmetadata', metadata, {once:true});
  function sync() {
    big.hidden = !video.paused;
    $('[data-act=play] use').setAttribute('href', video.paused ? '#play' : '#pause');
    $('[data-act=sound] use').setAttribute('href', video.muted || !video.volume ? '#mute' : '#sound');
    volume.value = video.muted ? 0 : video.volume;
    reveal();
  }
  function failed() {
    $('#playerror').hidden = false;
    big.hidden = true;
  }
  function play() {
    video.play().catch(e => { if (e.name !== 'AbortError') failed(); });
  }
  function jump(delta) {
    if (Number.isFinite(video.duration)) video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + delta));
  }
  async function fullscreen() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (player.requestFullscreen) await player.requestFullscreen();
    else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    else player.classList.toggle('maximized');
  }
  const actions = {
    play: () => video.paused ? play() : video.pause(),
    back: () => jump(-10), forward: () => jump(10),
    sound: () => {video.muted = !video.muted; if (!video.volume) video.volume = 1;},
    full: () => fullscreen().catch(() => player.classList.toggle('maximized')),
  };
  $$('[data-act]').forEach(button => button.onclick = actions[button.dataset.act]);
  $('#watch').onclick = () => {
    player.scrollIntoView({behavior:'smooth', block:'center'});
    player.focus({preventScroll:true});
    play();
  };
  video.onclick = () => player.classList.contains('idle') ? reveal() : actions.play();
  video.ondblclick = actions.full;
  big.onclick = play;
  seek.oninput = () => { video.currentTime = Number(seek.value); refresh(); };
  volume.oninput = () => {video.muted = false; video.volume = Number(volume.value);};
  $('.rate').onchange = event => video.playbackRate = Number(event.target.value);
  video.ontimeupdate = refresh;
  video.onplay = video.onvolumechange = sync;
  video.onpause = () => { sync(); save(); };
  video.onended = save;
  video.onerror = failed;
  if (video.error) failed();
  player.onpointermove = player.onfocusin = reveal;
  player.onkeydown = event => {
    if (event.target.matches('select,input') || (event.target.matches('button') && event.code === 'Space')) return;
    const action = {Space:'play', KeyK:'play', ArrowLeft:'back', ArrowRight:'forward', KeyM:'sound', KeyF:'full'}[event.code];
    if (action) {event.preventDefault(); actions[action](); reveal();}
  };
  window.addEventListener('pagehide', () => { if (!video.paused) save(); });
  document.addEventListener('visibilitychange', () => {if (document.hidden && !video.paused) save();});
}
