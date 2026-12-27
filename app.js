const $ = id => document.getElementById(id);
const canvas = $('canvas'), ctx = canvas.getContext('2d'), stage = $('stage'), wrap = $('wrap');
const MAX = 4096;
let original, base, result, history = [], zoom = 0, timer, comparing = false;
let cropping = false, cropStart = null, cropRect = null, name = 'image';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function load(source, w, h, label) {
  const scale = Math.min(1, MAX / Math.max(w, h));
  original = makeCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  original.getContext('2d').drawImage(source, 0, 0, original.width, original.height);
  name = label.replace(/\.[^.]+$/, '') || 'image';
  history = []; zoom = 0;
  setBase(original);
  if (scale < 1) $('info').textContent += ' (shrunk to fit ' + MAX + ')';
}

function openFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => { load(img, img.naturalWidth, img.naturalHeight, file.name); URL.revokeObjectURL(url); };
  img.onerror = () => { $('info').textContent = 'Could not read that image'; URL.revokeObjectURL(url); };
  img.src = url;
}

function setBase(c) {
  base = c;
  endCrop();
  $('width').value = c.width;
  $('height').value = c.height;
  $('undo').disabled = !history.length;
  render();
}

function change(next) {
  history.push(base);
  if (history.length > 8) history.shift();
  zoom = 0;
  setBase(next);
}

function render() {
  const w = base.width, h = base.height, n = +$('block').value;
  const input = base.getContext('2d').getImageData(0, 0, w, h).data;
  let img = n > 1 ? downscale(input, w, h, n, $('sampling').value) : { data: input, w, h };
  if ($('hard').checked) hardenEdges(img.data, img.w, img.h, +$('sens').value, +$('radius').value, +$('alpha').value);
  reduceColors(img.data, img.w, img.h, $('depth').value, $('dither').value, $('strength').value / 100);
  const small = makeCanvas(img.w, img.h);
  small.getContext('2d').putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
  let full = small;
  if (n > 1) {
    full = makeCanvas(w, h);
    const f = full.getContext('2d');
    f.imageSmoothingEnabled = false;
    f.drawImage(small, 0, 0, img.w * n, img.h * n);
  }
  result = { full, small };
  show();
}

function show() {
  canvas.width = base.width; canvas.height = base.height;
  ctx.drawImage(comparing ? base : result.full, 0, 0);
  applyZoom();
}

function fitZoom() {
  return Math.min((stage.clientWidth - 24) / base.width, (stage.clientHeight - 24) / base.height) || 1;
}

function applyZoom() {
  const z = zoom || fitZoom();
  canvas.style.width = base.width * z + 'px';
  canvas.style.height = base.height * z + 'px';
  $('info').textContent = `${base.width}×${base.height} · ${Math.round(z * 100)}%`;
}

function queue() {
  labels();
  clearTimeout(timer);
  $('info').textContent = 'Working…';
  timer = setTimeout(render, 80);
}

function labels() {
  $('strengthOut').value = $('strength').value + '%';
  $('sensOut').value = $('sens').value + '%';
  $('alphaOut').value = $('alpha').value;
  $('blockOut').value = $('block').value === '1' ? 'off' : $('block').value + ' px';
  for (const id of ['dither', 'strength']) $(id).disabled = $('depth').value === '24';
  for (const id of ['sens', 'radius', 'alpha']) $(id).disabled = !$('hard').checked;
  for (const id of ['sampling', 'small']) $(id).disabled = $('block').value === '1';
}

for (const id of ['depth', 'dither', 'hard', 'radius', 'sampling']) $(id).addEventListener('change', queue);
for (const id of ['strength', 'sens', 'alpha', 'block']) $(id).addEventListener('input', queue);

function turn(kind) {
  const w = base.width, h = base.height, rot = kind === 'left' || kind === 'right';
  const c = makeCanvas(rot ? h : w, rot ? w : h), x = c.getContext('2d');
  if (kind === 'right') { x.translate(h, 0); x.rotate(Math.PI / 2); }
  if (kind === 'left') { x.translate(0, w); x.rotate(-Math.PI / 2); }
  if (kind === 'h') { x.translate(w, 0); x.scale(-1, 1); }
  if (kind === 'v') { x.translate(0, h); x.scale(1, -1); }
  x.drawImage(base, 0, 0);
  change(c);
}
$('rotL').onclick = () => turn('left');
$('rotR').onclick = () => turn('right');
$('flipH').onclick = () => turn('h');
$('flipV').onclick = () => turn('v');

$('width').oninput = () => { if ($('lock').checked) $('height').value = Math.max(1, Math.round($('width').value * base.height / base.width)); };
$('height').oninput = () => { if ($('lock').checked) $('width').value = Math.max(1, Math.round($('height').value * base.width / base.height)); };
$('resize').onclick = () => {
  const clampSize = v => Math.min(MAX, Math.max(1, Math.round(+v) || 1));
  const c = makeCanvas(clampSize($('width').value), clampSize($('height').value)), x = c.getContext('2d');
  x.imageSmoothingEnabled = $('smooth').checked;
  x.imageSmoothingQuality = 'high';
  x.drawImage(base, 0, 0, c.width, c.height);
  change(c);
};
$('undo').onclick = () => { if (history.length) { zoom = 0; setBase(history.pop()); } };
$('reset').onclick = () => {
  for (const el of document.querySelectorAll('aside input, aside select')) {
    if (el.type === 'checkbox') el.checked = el.defaultChecked;
    else if (el.tagName === 'SELECT') el.selectedIndex = 0;
    else el.value = el.defaultValue;
  }
  history = []; zoom = 0; labels(); setBase(original);
};

function endCrop() {
  cropping = false; cropStart = cropRect = null;
  wrap.classList.remove('cropping');
  $('cropBox').hidden = $('cropApply').hidden = true;
  $('crop').textContent = 'Crop';
}
$('crop').onclick = () => {
  if (cropping) return endCrop();
  cropping = true;
  wrap.classList.add('cropping');
  $('crop').textContent = 'Cancel crop';
  $('info').textContent = 'Drag on the picture to choose an area';
};
function point(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * base.width),
    y: Math.round(Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) * base.height)
  };
}
wrap.onpointerdown = e => {
  if (!cropping) return;
  wrap.setPointerCapture(e.pointerId);
  cropStart = point(e);
};
wrap.onpointermove = e => {
  if (!cropStart) return;
  const p = point(e), box = $('cropBox');
  cropRect = { x: Math.min(p.x, cropStart.x), y: Math.min(p.y, cropStart.y), w: Math.abs(p.x - cropStart.x), h: Math.abs(p.y - cropStart.y) };
  Object.assign(box.style, {
    left: cropRect.x / base.width * 100 + '%', top: cropRect.y / base.height * 100 + '%',
    width: cropRect.w / base.width * 100 + '%', height: cropRect.h / base.height * 100 + '%'
  });
  box.hidden = false;
  $('cropApply').hidden = !(cropRect.w && cropRect.h);
  $('info').textContent = `Crop: ${cropRect.w}×${cropRect.h}`;
};
wrap.onpointerup = wrap.onpointercancel = () => { cropStart = null; };
$('cropApply').onclick = () => {
  const { x, y, w, h } = cropRect, c = makeCanvas(w, h);
  c.getContext('2d').drawImage(base, x, y, w, h, 0, 0, w, h);
  change(c);
};

$('zoomIn').onclick = () => { zoom = Math.min(32, (zoom || fitZoom()) * 1.5); applyZoom(); };
$('zoomOut').onclick = () => { zoom = Math.max(0.05, (zoom || fitZoom()) / 1.5); applyZoom(); };
$('zoomFit').onclick = () => { zoom = 0; applyZoom(); };
window.addEventListener('resize', () => base && applyZoom());

const compare = on => { if (comparing !== on) { comparing = on; show(); } };
$('compare').onpointerdown = () => compare(true);
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) $('compare').addEventListener(ev, () => compare(false));
$('compare').onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') compare(true); };
$('compare').onkeyup = $('compare').onblur = () => compare(false);
$('compare').oncontextmenu = e => e.preventDefault();

$('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
stage.ondragover = e => { e.preventDefault(); stage.classList.add('drag'); };
stage.ondragleave = () => stage.classList.remove('drag');
stage.ondrop = e => { e.preventDefault(); stage.classList.remove('drag'); openFile(e.dataTransfer.files[0]); };
window.addEventListener('paste', e => openFile([...e.clipboardData.files][0]));

// Inside claude.ai, saving goes through the page's download feature;
// opened as a plain file, it uses a normal download link.
const downloads = window.claude?.use ? window.claude.use('downloads') : null;
$('save').onclick = async () => {
  clearTimeout(timer); render();
  const c = $('small').checked && +$('block').value > 1 ? result.small : result.full;
  const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const blob = await indexedPng(data, c.width, c.height) || await new Promise(r => c.toBlob(r, 'image/png'));
  const filename = name + '-pressed.png';
  if (downloads) {
    const d = await downloads;
    if (!d) { $('info').textContent = 'Saving is not available in this view'; return; }
    try { await d.save({ filename, data: blob }); } catch { $('info').textContent = 'Not saved'; }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

function sample() {
  const c = makeCanvas(320, 240), x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, 240);
  sky.addColorStop(0, '#2b1e6b'); sky.addColorStop(0.6, '#e8607a'); sky.addColorStop(1, '#ffd27a');
  x.fillStyle = sky; x.fillRect(0, 0, 320, 240);
  x.fillStyle = '#fff3c4'; x.beginPath(); x.arc(220, 100, 48, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#3a2a55'; x.beginPath(); x.moveTo(0, 240); x.lineTo(0, 170); x.lineTo(90, 110); x.lineTo(180, 200); x.lineTo(250, 160); x.lineTo(320, 195); x.lineTo(320, 240); x.fill();
  load(c, 320, 240, 'sample');
}
$('sample').onclick = sample;

labels();
sample();
