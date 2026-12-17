// 挑做法的页 (ISSUES T73, 用户 12-17): try-step.mjs --variants writes data/cache/try/<tag>/pick/: index.html and img/*.jpg.
// Every camera: the old shot and each way's, one at a time behind a slider (and ← → keys), a button to hold the old one
// up, a choice per camera and overall, a note, and 「复制选择」, which puts the choice as text to paste back into the chat.
// Opens straight from disk, or is published as an artifact from its files (publish_files: index.html + img/*), to look
// at on a phone.

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function pickPage({ dir, tag, title, step, spots, variants }) {
  const out = join(dir, 'pick'), img = join(out, 'img');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(img, { recursive: true });
  const magick = spawnSync('magick', ['-version']).status === 0;
  const ways = [{ name: '旧', dir: 'old', note: '改动前', diff: '' }, ...variants.map((v) => ({ name: v.name, dir: v.dir, note: v.note ?? '', diff: v.diff ?? '' }))];
  const cams = spots.map((s) => ({ name: s.name, eye: s.eye, at: s.at, files: ways.map((w, i) => {
    const src = join(dir, w.dir, `${s.name}.png`);
    if (!existsSync(src)) return null;
    const f = `${s.name}-${i}.${magick ? 'jpg' : 'png'}`;
    if (magick) spawnSync('magick', [src, '-resize', '1280x', '-quality', '82', join(img, f)]);
    else cpSync(src, join(img, f));
    return `img/${f}`;
  }) }));
  const data = { tag, step, ways: ways.map(({ name, note, diff }) => ({ name, note, diff })), cams };
  const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="claude:search" content="A picker for comparing screenshots of a city game made with several versions of one change. Each camera shows the old picture and each version behind a slider; the viewer picks one per camera and overall, adds a note and copies the choice as text.">
<style>
:root{color-scheme:light dark;--bg:light-dark(#f4f1ea,#15181b);--ink:light-dark(#1d2124,#e9e6df);--mute:light-dark(#5d6468,#9aa2a6);--card:light-dark(#fff,#1f2327);--line:light-dark(#d9d3c7,#33393e);--acc:#c8402a}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 "Noto Sans SC",system-ui,sans-serif;overflow-x:clip}
header,main,footer{max-width:1240px;margin:auto;padding:16px}
h1{font-size:clamp(26px,4vw,40px);line-height:1.1;margin:8px 0}
.sub{color:var(--mute);font-size:14px}
.ways{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.ways div{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:8px 12px;font-size:14px;max-width:100%}
.ways b{color:var(--acc);margin-right:6px}
section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px;margin:16px 0}
section h2{font-size:18px;margin:0 0 8px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
section h2 span{color:var(--mute);font-size:13px;font-weight:400}
.view{position:relative;border-radius:8px;overflow:hidden;background:#000;aspect-ratio:16/10}
.view img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.tagv{position:absolute;left:10px;top:10px;background:rgba(0,0,0,.65);color:#fff;padding:4px 10px;border-radius:6px;font-weight:700}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:10px}
input[type=range]{flex:1 1 200px;accent-color:var(--acc);height:44px}
button{font:inherit;font-size:15px;min-height:44px;padding:0 14px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink);cursor:pointer}
button.on{background:var(--acc);border-color:var(--acc);color:#fff}
button:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid var(--acc);outline-offset:2px}
.pick{display:flex;flex-wrap:wrap;gap:6px}
textarea{width:100%;font:inherit;font-size:16px;min-height:80px;padding:10px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--ink)}
footer .bar{position:sticky;bottom:0;background:var(--bg);padding:10px 0}
#out{white-space:pre-wrap;color:var(--mute);font-size:13px}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head><body>
<header><h1>${esc(title)}</h1><div class="sub">${esc(step)} · 每个机位拖滑杆或按 ← → 换做法，按住「看旧图」对比，选一个；最后选总体、写备注、复制回对话。</div><div class="ways" id="ways"></div></header>
<main id="cams"></main>
<footer><h2>总体选哪种</h2><div class="pick" id="overall"></div><p><textarea id="note" placeholder="备注：哪里还要改，哪个机位不对……"></textarea></p>
<div class="bar"><button id="copy" class="on">复制选择</button><span id="msg" class="sub"></span></div><div id="out"></div></footer>
<script id="data" type="application/json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script>
{
const D = JSON.parse(document.getElementById('data').textContent);
const W = D.ways, e = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const st = { at: D.cams.map(() => Math.min(1, W.length - 1)), pick: D.cams.map(() => null), overall: null };
document.getElementById('ways').innerHTML = W.map((w) => '<div><b>' + e(w.name) + '</b>' + e(w.note) + (w.diff ? ' <span class="sub">（' + e(w.diff) + '）</span>' : '') + '</div>').join('');
document.getElementById('cams').innerHTML = D.cams.map((c, i) => '<section><h2>' + e(c.name) + '<span>机位 ' + e(c.eye) + ' → ' + e(c.at) + '</span></h2>'
  + '<div class="view" id="v' + i + '">' + c.files.map((f, k) => f ? '<img alt="' + e(c.name + ' ' + W[k].name) + '" src="' + e(f) + '" data-k="' + k + '" hidden>' : '').join('') + '<div class="tagv" id="t' + i + '"></div></div>'
  + '<div class="bar"><input type="range" id="r' + i + '" min="0" max="' + (W.length - 1) + '" step="1" aria-label="换做法"><button id="h' + i + '">按住看旧图</button></div>'
  + '<div class="pick" id="p' + i + '">' + W.slice(1).map((w) => '<button data-cam="' + i + '" data-w="' + e(w.name) + '">选 ' + e(w.name) + '</button>').join('') + '<button data-cam="' + i + '" data-w="旧">旧的更好</button><button data-cam="' + i + '" data-w="一样">差不多</button></div></section>').join('');
document.getElementById('overall').innerHTML = W.slice(1).map((w) => '<button data-w="' + e(w.name) + '">' + e(w.name) + '</button>').join('') + '<button data-w="都不要">都不要</button>';
const show = (i, k) => { document.querySelectorAll('#v' + i + ' img').forEach((im) => { im.hidden = +im.dataset.k !== k; }); document.getElementById('t' + i).textContent = W[k].name; };
const paint = () => {
  D.cams.forEach((c, i) => { document.getElementById('r' + i).value = st.at[i]; show(i, st.at[i]); document.querySelectorAll('#p' + i + ' button').forEach((b) => b.classList.toggle('on', b.dataset.w === st.pick[i])); });
  document.querySelectorAll('#overall button').forEach((b) => b.classList.toggle('on', b.dataset.w === st.overall));
  document.getElementById('out').textContent = text();
};
const text = () => '试跑 ' + D.tag + '（' + D.step + '）：总体' + (st.overall ? '选 ' + st.overall : '还没选') + '。'
  + D.cams.map((c, i) => c.name + (st.pick[i] ? '：' + st.pick[i] : '：没选')).join('，') + '。'
  + (document.getElementById('note').value.trim() ? '\\n备注：' + document.getElementById('note').value.trim() : '');
let focus = 0;
D.cams.forEach((c, i) => {
  const r = document.getElementById('r' + i), h = document.getElementById('h' + i);
  r.addEventListener('input', () => { st.at[i] = +r.value; focus = i; paint(); });
  const hold = (on) => show(i, on ? 0 : st.at[i]);
  h.addEventListener('pointerdown', () => hold(true)); for (const x of ['pointerup', 'pointerleave', 'pointercancel']) h.addEventListener(x, () => hold(false));
  document.getElementById('v' + i).addEventListener('pointerenter', () => { focus = i; });
});
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-w]'); if (!b) return;
  if (b.dataset.cam !== undefined) { const i = +b.dataset.cam; st.pick[i] = st.pick[i] === b.dataset.w ? null : b.dataset.w; } else st.overall = st.overall === b.dataset.w ? null : b.dataset.w;
  save(); paint();
});
document.addEventListener('keydown', (ev) => {
  if (ev.target.tagName === 'TEXTAREA') return;
  if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { st.at[focus] = Math.max(0, Math.min(W.length - 1, st.at[focus] + (ev.key === 'ArrowRight' ? 1 : -1))); paint(); ev.preventDefault(); }
});
document.getElementById('note').addEventListener('input', () => { save(); paint(); });
document.getElementById('copy').addEventListener('click', async () => {
  const m = document.getElementById('msg');
  try { await navigator.clipboard.writeText(text()); m.textContent = '已复制，贴回对话就行'; } catch { m.textContent = '复制不了：从下面选中文字手动复制'; }
});
const KEY = 'pick-' + D.tag;
function save() { try { localStorage.setItem(KEY, JSON.stringify({ pick: st.pick, overall: st.overall, note: document.getElementById('note').value })); } catch {} }
try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) { if (Array.isArray(s.pick) && s.pick.length === st.pick.length) st.pick = s.pick; st.overall = s.overall ?? null; document.getElementById('note').value = s.note ?? ''; } } catch {}
paint();
}
</script>
</body></html>
`;
  writeFileSync(join(out, 'index.html'), html);
  return join(out, 'index.html');
}
