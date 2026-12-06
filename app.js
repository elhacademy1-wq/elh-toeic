/* ELH TOEIC Practice – giao diện (bản 03/12/2026). Không chứa đề hay đáp án: mọi nội dung lấy từ Sheet qua Apps Script. */
'use strict';
const CFG = window.ELH_CONFIG || {};
const $ = s => document.querySelector(s);
const app = $('#app');
const S = {
  token: null, user: null, lessons: [], library: null, page: 'home',
  f: { bo_de: '', test: '', ky_nang: '', tt: '' }, open: {}, swTab: 'Speaking',
  pending: null, exam: null, result: null, showAll: false, readerDoc: null, readerFile: 0, check: null
};
const PAGES = { home: ['⌂', 'Tổng quan'], bank: ['▤', 'Ngân hàng đề'], sw: ['▧', 'Tự học Speaking–Writing'], history: ['◷', 'Lịch sử làm bài'], teacher: ['▦', 'Khu giáo viên'] };

// ---------- Tiện ích ----------
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function md(s) {
  return esc(s).replace(/\[\[hinh:([^\]\s]+)\]\]/g, (_, u) => { u = u.replace(/&amp;/g, '&'); const src = /^blob:/.test(u) ? u : (driveImg(u) || safeSrc(u)); return src ? `<img class="q-img" src="${esc(src)}" alt="Hình" onerror="imgFail(this)">` : ''; }).replace(/&lt;br\s*\/?&gt;/gi, '<br>').replace(/\n/g, '<br>')
    .replace(/--\s?(\d{1,3})\s?--/g, '<b class="blank">($1)</b>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>');
}
const btn = (label, action, cls = '', extra = '') => `<button class="${cls}" onclick="${action}" ${extra}>${label}</button>`;
const store = {
  get(k, f) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : f; } catch { return f; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { } }
};
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 3500); }
const loading = (msg = 'Đang tải…') => `<p class="meta"><span class="spinner"></span>${esc(msg)}</p>`;
const fmtTime = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const isTeacher = () => S.user && S.user.role === 'teacher';
function driveId(url) { const m = String(url || '').match(/\/d\/([\w-]{20,})|[?&]id=([\w-]{20,})|\/folders\/([\w-]{20,})/); return m ? (m[1] || m[2] || m[3]) : ''; }
function driveImg(url) { const id = driveId(url); return id ? 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1600' : ''; }
function safeSrc(u) { u = String(u || '').trim(); return /^(https?:\/\/|images\/|\.\/images\/)/i.test(u) ? u : ''; }
function img(web, drive, cls = 'q-img') {
  const a = safeSrc(web), b = driveImg(drive);
  if (!a && !b) return '';
  return `<img class="${cls}" src="${esc(a || b)}" ${a && b ? `data-fb="${esc(b)}"` : ''} onerror="imgFail(this)" alt="Hình minh họa">`;
}
window.imgFail = el => { if (el.dataset.fb) { el.src = el.dataset.fb; el.removeAttribute('data-fb'); } else { el.replaceWith(Object.assign(document.createElement('p'), { className: 'meta', textContent: 'Không tải được hình. Vui lòng báo ELH.' })); } };

// ---------- Gọi máy chủ ----------
async function api(action, payload = {}) {
  let res;
  try {
    res = await fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: S.token, ...payload }) });
  } catch (e) { throw Object.assign(new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'), { code: 'NETWORK' }); }
  let data;
  try { data = await res.json(); } catch { throw Object.assign(new Error('Máy chủ trả về dữ liệu lạ. Kiểm tra lại link Apps Script trong config.js.'), { code: 'BAD_RESPONSE' }); }
  if (!data.ok) {
    if (['NO_TOKEN', 'TOKEN_EXPIRED', 'BAD_TOKEN'].includes(data.code)) { signOut(data.error); }
    if (data.code === 'NOT_ALLOWED') { signOut(); showGate(`<div class="alert">${esc(data.error)}<br>${esc(CFG.CONTACT || '')}</div>`, true); }
    throw Object.assign(new Error(data.error), { code: data.code });
  }
  return data;
}

// ---------- Đăng nhập ----------
function jwtExp(t) { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000; } catch { return 0; } }
function showGate(extra = '', withButton = true) {
  $('#shell').hidden = true; $('#gate').hidden = false;
  $('#gate-body').innerHTML = extra + (withButton ? '<div id="gbtn"></div><p class="meta">Đăng nhập bằng Gmail đã đăng ký với ELH.</p>' : '');
  if (withButton) renderGoogleButton();
}
function renderGoogleButton() {
  if (CFG.DEV_EMAIL) { $('#gbtn').innerHTML = btn('Đăng nhập (chế độ thử)', 'devLogin()', 'primary'); return; }
  if (!window.google || !google.accounts || !google.accounts.id) { setTimeout(renderGoogleButton, 200); return; }
  google.accounts.id.initialize({ client_id: CFG.GOOGLE_CLIENT_ID, callback: r => onCredential(r.credential), auto_select: true, cancel_on_tap_outside: false });
  google.accounts.id.renderButton($('#gbtn'), { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: 'vi' });
}
window.devLogin = () => onCredential('dev:' + CFG.DEV_EMAIL);
function onCredential(token) {
  S.token = token;
  store.set('elh-token', { token, exp: token.startsWith('dev:') ? Date.now() + 864e5 : jwtExp(token) });
  boot();
}
function signOut(msg) {
  S.token = null; S.user = null; store.set('elh-token', null);
  if (msg) showGate(`<div class="alert">${esc(msg)}</div>`);
}
window.logout = () => {
  if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
  signOut(); showGate();
};
async function boot() {
  $('#gate-body').innerHTML = loading('Đang kiểm tra tài khoản…');
  try {
    const d = await api('catalog');
    S.user = d.user; S.lessons = d.lessons;
    S.exam = store.get(examKey(), null);
    $('#gate').hidden = true; $('#shell').hidden = false;
    const label = `${esc(S.user.name || S.user.email)}<br>${esc(S.user.email)}<br>${isTeacher() ? 'Giáo viên' : 'Học viên'}`;
    $('#who').innerHTML = label; $('#who-top').textContent = S.user.email;
    let last = ''; try { last = sessionStorage.getItem('elh-page') || ''; } catch { }
    go(last === 'exam' && S.exam ? 'exam' : (PAGES[last] ? last : 'home'));
  } catch (e) {
    if (!$('#gate').hidden && !['NOT_ALLOWED', 'NO_TOKEN', 'TOKEN_EXPIRED', 'BAD_TOKEN'].includes(e.code)) showGate(`<div class="alert">${esc(e.message)}</div>`);
  }
}
const examKey = () => 'elh-exam:' + (S.user ? S.user.email : '');

// ---------- Điều hướng ----------
window.go = function (p) {
  if (S.page === 'exam' && p !== 'exam') destroyPlayer();
  if (S.page === 'result' && p !== 'result') destroyPlayer();
  S.page = p; try { sessionStorage.setItem('elh-page', p); } catch { }
  render(); window.scrollTo(0, 0);
};
function render() {
  $('#nav').innerHTML = Object.entries(PAGES).filter(([k]) => k !== 'teacher' || isTeacher())
    .map(([k, v]) => btn(`<span>${v[0]}</span>${v[1]}`, `go('${k}')`, S.page === k ? 'active' : '')).join('');
  $('#crumb').textContent = PAGES[S.page] ? PAGES[S.page][1] : ({ upload: 'Tải đề từ file Word', setup: 'Chuẩn bị làm bài', exam: 'Làm bài', result: 'Kết quả', reader: 'Tự học Speaking–Writing' }[S.page] || '');
  ({ upload: openUploader, home: renderHome, bank: renderBank, setup: renderSetup, exam: renderExam, result: renderResult, history: renderHistory, sw: renderSW, reader: renderReader, teacher: renderTeacher }[S.page] || renderHome)();
}

// ---------- Trang chủ ----------
function renderHome() {
  const ex = S.exam;
  const ready = S.lessons.filter(l => l.playable);
  app.innerHTML = `<section class="hero"><div class="rings"></div><div class="meta">TOEIC · ENGLITERATE LEARNING HUB</div>
    <h1>Tiếp tục luyện TOEIC sau khóa học</h1><p>Làm đề Listening và Reading, xem lời giải từng phương án, mở video ELH chữa bài và tìm tài liệu tự học Speaking – Writing.</p>
    ${ex ? btn('Tiếp tục bài đang làm: ' + esc(ex.lesson.ten_bai), "go('exam')") : btn('Mở ngân hàng đề', "go('bank')")}</section>
    <div class="tiles">${btn('<div><strong>Luyện đề Listening &amp; Reading</strong><span>Chọn theo bộ đề, Test, kỹ năng và Part</span></div><b>LR</b>', "go('bank')", 'tile')}
    ${btn('<div><strong>Tự học Speaking &amp; Writing</strong><span>Đọc tài liệu ELH theo kỹ năng</span></div><b>SW</b>', "go('sw')", 'tile')}</div>
    <h2>Bài làm được ngay</h2><div class="grid">${ready.slice(0, 6).map(card).join('') || '<div class="empty">Chưa có bài nào mở. ELH đang cập nhật ngân hàng đề.</div>'}</div>`;
}

// ---------- Ngân hàng đề ----------
const partLabel = p => String(p).toLowerCase() === 'full' ? 'Cả Test' : 'Part ' + p;
function uniq(key) { return [...new Set(S.lessons.map(l => String(l[key] || '')).filter(Boolean))].sort((a, b) => (isNaN(a) || isNaN(b)) ? a.localeCompare(b, 'vi') : a - b); }
function card(l) {
  const chips = [`<span class="chip">${esc(l.ky_nang)}</span>`, `<span class="chip">${esc(partLabel(l.part))}</span>`];
  if (l.demo) chips.push('<span class="chip warn">Bài demo</span>');
  if (l.videos && l.videos.length) chips.push('<span class="chip ok">Có video chữa</span>');
  if (isTeacher() && l.trang_thai !== 'Đã duyệt') chips.push(`<span class="chip gray">${esc(l.trang_thai)}</span>`);
  if (isTeacher() && l.serious) chips.push('<span class="chip bad">Lỗi dữ liệu</span>');
  if (l.chi_hoc_vien_elh) chips.push('<span class="chip warn">🔒 Học viên ELH</span>');
  const mins = l.thoi_luong_phut ? ` · ${l.thoi_luong_phut} phút ${l.thoi_luong_chinh_thuc ? '' : '(luyện tập)'}` : '';
  return `<article class="card"><div>${chips.join('')}${doneChip(l)}</div><h3>${esc(l.ten_bai)}</h3><p class="meta">${l.so_cau || '?'} câu${mins}</p><div class="row">${lessonAction(l)}</div></article>`;
}
function doneChip(l) {
  const d = l.da_lam;
  if (!d) return '<span class="chip gray">Chưa làm</span>';
  return `<span class="chip ok" title="Lần gần nhất: ${esc(d.gan_nhat)}">✓ Đã làm ${d.lan} lần · cao nhất ${d.tot_nhat}/${d.tong}</span>`;
}
function lessonAction(l) {
  if (l.locked) return `<span class="meta">Dành riêng cho học viên ELH</span>`;
  if (!l.playable) return '<span class="meta">Đang bổ sung</span>';
  return btn(l.da_lam ? 'Làm lại' : 'Làm bài', `openLesson('${esc(l.ma_bai)}')`, l.da_lam ? '' : 'primary') +
    (l.da_lam && l.da_lam.ma_lan_lam ? btn('Xem kết quả gần nhất', `openReview('${esc(l.da_lam.ma_lan_lam)}')`) : '');
}
// Part kế tiếp cùng bộ đề + Test + kỹ năng (Part 5 → 6 → 7)
function nextPart(l) {
  if (!/^\d+$/.test(String(l.part))) return null;
  return S.lessons.find(x => x.bo_de === l.bo_de && String(x.test) === String(l.test) && x.ky_nang === l.ky_nang && String(x.part) === String(Number(l.part) + 1)) || null;
}
window.setF = (k, v) => { S.f[k] = v; render(); };
function sel(label, key, opts, fmt = x => x) {
  return `<label class="meta">${label}<select onchange="setF('${key}',this.value)"><option value="">Tất cả</option>${opts.map(o => `<option value="${esc(o)}" ${S.f[key] === o ? 'selected' : ''}>${esc(fmt(o))}</option>`).join('')}</select></label>`;
}
function renderBank() {
  const f = S.f;
  const list = S.lessons.filter(l => (!f.bo_de || l.bo_de === f.bo_de) && (!f.test || String(l.test) === f.test) && (!f.ky_nang || l.ky_nang === f.ky_nang) &&
    (!f.tt || (f.tt === 'done' ? !!l.da_lam : !l.da_lam)));
  const tests = {};
  list.forEach(l => { const k = l.bo_de + '|' + l.test; (tests[k] = tests[k] || { bo_de: l.bo_de, test: l.test, items: [] }).items.push(l); });
  const keys = Object.keys(tests).sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
  const partOrder = p => String(p).toLowerCase() === 'full' ? 99 : Number(p) || 50;
  const row = l => {
    const full = String(l.part).toLowerCase() === 'full';
    const name = full ? `${esc(l.ky_nang)} đầy đủ <span class="meta">(Part ${l.ky_nang === 'Listening' ? '1–4' : '5–7'} liên tiếp)</span>` : `Part ${esc(l.part)}`;
    const mins = l.thoi_luong_phut ? ` · ${l.thoi_luong_phut} phút` : '';
    return `<div class="prow ${full ? 'full' : ''}"><div><b>${name}</b>${l.chi_hoc_vien_elh ? ' <span class="chip warn">🔒 Học viên ELH</span>' : ''}${isTeacher() && l.trang_thai !== 'Đã duyệt' ? ` <span class="chip gray">${esc(l.trang_thai)}</span>` : ''}${isTeacher() && l.serious ? ' <span class="chip bad">Lỗi dữ liệu</span>' : ''}
      <div class="meta">${l.so_cau || '?'} câu${mins}${l.videos && l.videos.length ? ' · có video chữa' : ''}</div></div><div>${l.playable || l.da_lam ? doneChip(l) : ''}</div><div class="row">${lessonAction(l)}</div></div>`;
  };
  const block = k => {
    const t = tests[k], open = S.f.bo_de || S.f.test || S.open[k] ? 'open' : '';
    const done = t.items.filter(l => l.da_lam).length;
    const skills = ['Listening', 'Reading'].concat([...new Set(t.items.map(l => l.ky_nang))].filter(x => !['Listening', 'Reading'].includes(x)));
    const body = skills.map(sk => {
      const ls = t.items.filter(l => l.ky_nang === sk).sort((a, b) => partOrder(a.part) - partOrder(b.part));
      return ls.length ? `<div class="skill"><h4>${esc(sk)}</h4>${ls.map(row).join('')}</div>` : '';
    }).join('');
    return `<details class="panel test-acc" ${open} ontoggle="S.open['${esc(k)}']=this.open"><summary><span><b>${esc(t.bo_de)} · Test ${esc(t.test)}</b><span class="meta"> · ${t.items.length} bài</span></span>
      <span class="chip ${done ? 'ok' : 'gray'}">Đã làm ${done}/${t.items.length}</span></summary>${body}</details>`;
  };
  const tt = `<label class="meta">Tình trạng<select onchange="setF('tt',this.value)"><option value="">Tất cả</option><option value="done" ${f.tt === 'done' ? 'selected' : ''}>Đã làm</option><option value="todo" ${f.tt === 'todo' ? 'selected' : ''}>Chưa làm</option></select></label>`;
  app.innerHTML = `<h1 class="title">Ngân hàng đề</h1><div class="meta">Bấm vào một Test để mở các Part. Có thể luyện riêng từng Part hoặc làm cả phần ${'Reading'} liên tiếp.</div>
    <div class="filters">${sel('Bộ đề', 'bo_de', uniq('bo_de'))}${sel('Test', 'test', uniq('test'), x => 'Test ' + x)}${sel('Kỹ năng', 'ky_nang', uniq('ky_nang'))}${tt}
    ${Object.values(f).some(Boolean) ? btn('Bỏ lọc', "S.f={bo_de:'',test:'',ky_nang:'',tt:''};render()") : ''}</div>
    <p class="meta">${keys.length} Test · ${list.filter(l => l.playable).length} bài làm được · bạn đã làm ${S.lessons.filter(l => l.da_lam).length} bài</p>
    ${keys.map(block).join('') || '<div class="empty">Không có bài theo bộ lọc này.</div>'}`;
}

// ---------- Chuẩn bị làm bài ----------
window.openLesson = async function (id) {
  S.pending = null; S.page = 'setup'; render();
  try { const d = await api('lesson', { ma_bai: id }); S.pending = d.lesson; renderSetup(); }
  catch (e) { app.innerHTML = `<div class="empty">${esc(e.message)}</div>` + btn('Về ngân hàng đề', "go('bank')"); }
};
function suggestedSeconds(l) {
  if (l.thoi_luong_phut) return l.thoi_luong_phut * 60;
  if (l.audio) return 0; // Listening: theo audio
  return Math.ceil(l.questions.length * 36 / 60) * 60; // Reading: ~36 giây/câu
}
function renderSetup() {
  const l = S.pending;
  if (!l) { app.innerHTML = loading('Đang mở bài…'); return; }
  const sec = suggestedSeconds(l);
  app.innerHTML = `<section class="panel" style="max-width:760px">
    <h1 class="title">${esc(l.ten_bai)}</h1><div class="meta">${esc(l.ky_nang)} · ${esc(partLabel(l.part))} · ${l.questions.length} câu</div>
    ${l.demo ? '<p class="chip warn">Bài demo – dữ liệu thử của hệ thống</p>' : ''}
    ${isTeacher() && l.trang_thai !== 'Đã duyệt' ? `<p class="flag">Bài đang ở trạng thái <b>${esc(l.trang_thai)}</b>: chỉ giáo viên thấy. Học viên chưa làm được.</p>` : ''}
    <p>Web tự đếm thời gian làm bài${sec ? ` (thời lượng gợi ý: ${Math.round(sec / 60)} phút)` : ''}. Không giới hạn thời gian${l.audio ? '; được dừng, tua và đổi tốc độ audio' : ''}.</p>
    ${partsOf(l).length > 1 ? `<p class="meta">Bài gồm ${partsOf(l).map(p => 'Part ' + p).join(', ')} làm liên tiếp. Hết mỗi Part có nút chuyển sang Part sau.</p>` : ''}
    <p class="meta">Đáp án, lời giải${l.audio ? ', transcript' : ''} và video chữa chỉ hiện sau khi nộp bài. Bài đang làm được lưu trên trình duyệt này.</p>
    ${S.exam && S.exam.lesson.ma_bai !== l.ma_bai ? `<p class="flag">Bạn còn bài <b>${esc(S.exam.lesson.ten_bai)}</b> chưa nộp. Bắt đầu bài này sẽ bỏ bài đó.</p>` : ''}
    ${S.exam && S.exam.lesson.ma_bai === l.ma_bai ? `<p class="flag">Bạn đang làm dở bài này.</p>${btn('Làm tiếp', "go('exam')", 'primary')} ` : ''}
    <div class="row" style="margin-top:12px">${btn(S.exam && S.exam.lesson.ma_bai === l.ma_bai ? 'Làm lại từ đầu' : 'Bắt đầu làm bài', 'startExam(false)', S.exam && S.exam.lesson.ma_bai === l.ma_bai ? '' : 'primary')}${btn('Quay lại', "go('bank')")}</div></section>`;
}
window.startExam = function (timed) {
  const l = S.pending, sec = suggestedSeconds(l);
  S.exam = { lesson: l, index: 0, answers: {}, marks: {}, timed, startedAt: Date.now(), deadline: timed && sec ? Date.now() + sec * 1000 : null, audioStartedAt: null, audioEnded: false };
  saveExam(); go('exam');
};
const saveExam = () => store.set(examKey(), S.exam);
const partsOf = l => [...new Set(l.questions.map(q => String(q.part || '')).filter(Boolean))];

// ---------- Làm bài ----------
function renderExam() {
  const ex = S.exam;
  if (!ex) { go('bank'); return; }
  S.autoTried = false;
  const l = ex.lesson;
  app.innerHTML = `<section class="panel exam-top"><div><div class="meta">${ex.timed ? 'Bấm giờ' : 'Luyện tập'}${l.demo ? ' · Bài demo' : ''}</div><strong>${esc(l.ten_bai)}</strong></div>
    <div class="row"><span class="timer" id="time"></span>${btn('Nộp bài', 'askSubmit()', 'primary')}</div>
    ${partsOf(l).length > 1 ? '<div class="row part-tabs" id="part-tabs" style="width:100%"></div>' : ''}
    ${l.audio ? `<div class="audio-bar" style="width:100%"><div class="yt-wrap"><div id="yt"></div>${ex.timed ? '<div class="yt-shield"></div>' : ''}</div><div id="audio-ctl" class="row"></div></div>` : ''}</section>
    <div class="exam"><div id="ex-main"></div><details class="panel palette-wrap" id="ex-pal" ${innerWidth > 900 ? 'open' : ''}><summary>Danh sách câu</summary><div id="ex-pal-body"></div></details></div>`;
  renderQuestion();
  if (l.audio) setupExamAudio();
  tick();
}
function renderQuestion() {
  const ex = S.exam, l = ex.lesson, i = ex.index, q = l.questions[i], n = l.questions.length;
  const g = q.ma_nhom ? l.groups.find(x => x.ma_nhom === q.ma_nhom) : null;
  const groupHtml = g && (g.noi_dung || g.hinh_web || g.hinh_drive) ? `<section class="panel passage">${img(g.hinh_web, g.hinh_drive)}${g.noi_dung && !l.audio ? md(g.noi_dung) : ''}</section>` : '';
  const chosen = ex.answers[q.so_cau];
  const qHtml = `<section class="panel"><div class="row between"><span class="chip">${q.part ? 'Part ' + esc(q.part) + ' · ' : ''}Câu ${esc(q.so_cau)} · ${i + 1}/${n}</span>${btn(ex.marks[q.so_cau] ? 'Bỏ đánh dấu' : 'Đánh dấu xem lại', 'flagQ()', ex.marks[q.so_cau] ? 'marked' : '')}</div>
    ${img(q.hinh_web, q.hinh_drive)}${q.cau_hoi ? `<div class="q-text">${md(q.cau_hoi)}</div>` : ''}
    <div class="options">${q.options.map(o => `<button aria-pressed="${chosen === o.key}" class="${chosen === o.key ? 'active' : ''}" onclick="choose('${o.key}')"><strong>${o.key}.</strong> ${md(o.text)}</button>`).join('')}</div>
    <div class="row between"><button ${i === 0 ? 'disabled' : ''} onclick="jump(${i - 1})">Câu trước</button>${nextBtn(l, i)}</div></section>`;
  $('#ex-main').innerHTML = groupHtml && innerWidth > 900 && !l.audio ? `<div class="split">${groupHtml}${qHtml}</div>` : groupHtml + (groupHtml ? '<div style="height:12px"></div>' : '') + qHtml;
  const done = Object.keys(ex.answers).length, marked = Object.values(ex.marks).filter(Boolean).length;
  const parts = partsOf(l), cell = (x, j) => btn(esc(x.so_cau), `jump(${j})`, [ex.answers[x.so_cau] ? 'done' : '', ex.marks[x.so_cau] ? 'marked' : '', i === j ? 'current' : ''].join(' '), `aria-label="Câu ${esc(x.so_cau)}"`);
  const tabs = $('#part-tabs');
  if (tabs) tabs.innerHTML = parts.map(p => { const j = l.questions.findIndex(x => String(x.part) === p), qn = l.questions.filter(x => String(x.part) === p);
    return btn(`Part ${esc(p)} <span class="meta">${qn.filter(x => ex.answers[x.so_cau]).length}/${qn.length}</span>`, `jump(${j})`, String(q.part) === p ? 'active' : ''); }).join('');
  $('#ex-pal-body').innerHTML = (parts.length > 1 ? parts.map(p => `<div class="meta pal-h">Part ${esc(p)}</div><div class="palette">${l.questions.map((x, j) => String(x.part) === p ? cell(x, j) : '').join('')}</div>`).join('')
    : `<div class="palette">${l.questions.map(cell).join('')}</div>`) + `
    <div class="meta">${done}/${n} đã làm · ${marked} đánh dấu</div>
    <div class="legend meta" style="margin-top:8px"><span><i style="outline:2px solid #0a4a76"></i>Câu đang làm</span><span><i style="background:#e4f7fc;border-color:#4fc8ee"></i>Đã làm</span><span><i></i>Chưa làm</span><span><i style="box-shadow:inset 0 -4px #de9422"></i>Đánh dấu xem lại</span></div>`;
}
function nextBtn(l, i) {
  const n = l.questions.length, q = l.questions[i], nx = l.questions[i + 1];
  if (i === n - 1) return btn('Nộp bài', 'askSubmit()', 'primary');
  if (nx && q.part && nx.part && String(nx.part) !== String(q.part)) return btn(`Hết Part ${esc(q.part)} · Chuyển sang Part ${esc(nx.part)} →`, `jump(${i + 1})`, 'primary');
  return `<button onclick="jump(${i + 1})">Câu tiếp theo</button>`;
}
window.choose = k => { const q = S.exam.lesson.questions[S.exam.index]; S.exam.answers[q.so_cau] = k; saveExam(); renderQuestion(); };
window.flagQ = () => { const q = S.exam.lesson.questions[S.exam.index]; S.exam.marks[q.so_cau] = !S.exam.marks[q.so_cau]; saveExam(); renderQuestion(); };
window.jump = i => {
  S.exam.index = i; saveExam(); renderQuestion();
  if (innerWidth <= 900) { const p = $('#ex-pal'); if (p) p.open = false; }
  const m = $('#ex-main'), top = m.getBoundingClientRect().top;
  if (innerWidth <= 900 || top < 0 || top > innerHeight * 0.5) m.scrollIntoView({ block: 'start' });
};
window.askSubmit = () => {
  const l = S.exam.lesson, blanks = l.questions.filter(q => !S.exam.answers[q.so_cau]).map(q => q.so_cau);
  $('#confirm-text').textContent = blanks.length ? `Còn ${blanks.length} câu bỏ trống: ${blanks.join(', ')}.` : 'Bạn đã trả lời tất cả các câu.';
  $('#confirm').showModal();
};
window.closeConfirm = () => $('#confirm').close();
let submitting = false;
window.submitExam = async function (auto) {
  if (!S.exam || submitting) return;
  submitting = true;
  if ($('#confirm').open) $('#confirm').close();
  const ex = S.exam;
  const old = $('#sending'); if (old) old.remove();
  if (S.page === 'exam') app.insertAdjacentHTML('afterbegin', `<div class="panel" id="sending">${loading(auto ? 'Hết giờ. Đang nộp bài…' : 'Đang nộp bài…')}</div>`);
  try {
    const d = await api('submit', { ma_bai: ex.lesson.ma_bai, answers: ex.answers, che_do: ex.timed ? 'timed' : 'practice', thoi_gian_lam_giay: (Date.now() - ex.startedAt) / 1000 });
    S.exam = null; saveExam(); S.result = d.result; S.showAll = false; go('result');
    api('catalog').then(c => { S.lessons = c.lessons; if (S.page === 'result') drawNextLinks(); }).catch(() => { });
  } catch (e) {
    const s = $('#sending'); if (s) s.innerHTML = `<p class="flag">Chưa nộp được: ${esc(e.message)} Bài làm vẫn được giữ.</p>${btn('Thử nộp lại', 'submitExam(false)', 'primary')}`;
  } finally { submitting = false; }
};
function tick() {
  const ex = S.exam, el = $('#time');
  if (!ex || S.page !== 'exam' || !el) return;
  if (ex.deadline) {
    const s = Math.max(0, (ex.deadline - Date.now()) / 1000);
    el.textContent = fmtTime(s); el.classList.toggle('low', s < 60);
    if (s <= 0 && !S.autoTried) { S.autoTried = true; submitExam(true); }
  } else el.textContent = ex.timed ? '' : fmtTime((Date.now() - ex.startedAt) / 1000);
}
setInterval(tick, 500);

// ---------- Audio YouTube ----------
let player = null, ytReady = null;
function loadYT() {
  if (ytReady) return ytReady;
  ytReady = new Promise((res, rej) => {
    if (window.YT && YT.Player) return res();
    window.onYouTubeIframeAPIReady = res;
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => { ytReady = null; rej(); }; document.head.appendChild(s);
  });
  return ytReady;
}
function destroyPlayer() { if (player && player.destroy) { try { player.destroy(); } catch { } } player = null; }
// File mp3 (ví dụ audio/Practice1_Part1.mp3 trên GitHub): dùng thẻ <audio> nhưng giữ cách gọi giống trình phát YouTube
function makeMp3Player(host, a, opts) {
  const box = document.getElementById(host); if (!box) return Promise.reject();
  const au = document.createElement('audio');
  au.src = a.url; au.preload = 'auto'; au.controls = !!opts.controls; au.style.width = '100%';
  box.replaceWith(au); au.id = host;
  const wrap = au.closest('.yt-wrap');
  if (wrap) { wrap.classList.add('mp3'); if (!opts.controls) wrap.style.display = 'none'; }
  const start = a.bat_dau || 0, end = a.ket_thuc || 0;
  const fire = d => (opts.onState || (() => { }))({ data: d });
  au.addEventListener('play', () => fire(1)); au.addEventListener('pause', () => { if (!au.ended) fire(2); });
  au.addEventListener('ended', () => fire(0));
  au.addEventListener('timeupdate', () => { if (end && au.currentTime >= end) { au.pause(); fire(0); } });
  au.addEventListener('error', () => { const c = $('#audio-ctl'); if (c) c.innerHTML = '<span class="flag">Không phát được file audio. Báo ELH kiểm tra link audio.</span>'; });
  const p = {
    mp3: true,
    playVideo: () => { const r = au.play(); if (r && r.catch) r.catch(() => { }); },
    pauseVideo: () => au.pause(),
    seekTo: t => { au.currentTime = Math.max(0, t); },
    getCurrentTime: () => au.currentTime,
    getPlayerState: () => au.ended ? 0 : au.paused ? 2 : 1,
    setPlaybackRate: r => { au.playbackRate = r; },
    destroy: () => { au.pause(); au.removeAttribute('src'); au.load(); const d = document.createElement('div'); d.id = host; au.replaceWith(d); }
  };
  player = p;
  return new Promise(res => {
    let done = false; const go = () => { if (done) return; done = true; if (start) au.currentTime = start; res(p); };
    au.addEventListener('loadedmetadata', go, { once: true }); setTimeout(go, 4000);
  });
}
function makePlayer(host, a, opts) {
  destroyPlayer();
  if (!a.youtube_id && a.url) return makeMp3Player(host, a, opts);
  const vars = { rel: 0, modestbranding: 1, playsinline: 1, controls: opts.controls ? 1 : 0, disablekb: opts.controls ? 0 : 1, start: Math.floor(a.bat_dau || 0) };
  if (a.ket_thuc) vars.end = Math.ceil(a.ket_thuc);
  return loadYT().then(() => new Promise(res => {
    player = new YT.Player(host, { videoId: a.youtube_id, playerVars: vars, events: { onReady: () => res(player), onStateChange: opts.onState || (() => { }), onError: () => { const c = $('#audio-ctl'); if (c) c.innerHTML = '<span class="flag">Không phát được audio (video có thể đã bị ẩn hoặc chặn nhúng). Báo ELH.</span>'; } } });
  }));
}
function setupExamAudio() {
  const ex = S.exam, a = ex.lesson.audio, ctl = $('#audio-ctl');
  if (!a || (!a.youtube_id && !a.url)) { ctl.innerHTML = '<span class="flag">Bài chưa có link audio hợp lệ.</span>'; return; }
  ctl.innerHTML = loading('Đang tải audio…');
  makePlayer('yt', a, {
    controls: !ex.timed,
    onState: e => {
      if (e.data === 0 && S.exam && S.exam.timed) {
        S.exam.audioEnded = true;
        if (!S.exam.deadline) { S.exam.deadline = Date.now() + 15000; }
        saveExam(); drawAudioCtl();
      }
      if (!S.exam || S.exam.timed) return;
      drawAudioCtl();
    }
  }).then(() => {
    if (ex.timed && ex.audioStartedAt && !ex.audioEnded) { player.seekTo((a.bat_dau || 0) + (Date.now() - ex.audioStartedAt) / 1000, true); player.playVideo(); }
    drawAudioCtl();
    if (player && player.mp3 && ex.rate) player.setPlaybackRate(ex.rate);
  }).catch(() => { ctl.innerHTML = '<span class="flag">Không tải được trình phát audio. Kiểm tra mạng rồi tải lại trang.</span>'; });
}
function drawAudioCtl() {
  const ex = S.exam, ctl = $('#audio-ctl');
  if (!ctl || !ex || !player) return;
  if (ex.timed) {
    ctl.innerHTML = ex.audioEnded ? '<span class="meta">Audio đã phát xong.</span>' : ex.audioStartedAt ? '<span class="meta">Đang phát · chỉ phát một lần</span>' : btn('▶ Bắt đầu phát (một lần)', 'startTimedAudio()', 'primary');
    return;
  }
  const playing = player.getPlayerState && player.getPlayerState() === 1;
  ctl.innerHTML = btn('⟲ 5 giây', 'seekBy(-5)') + btn(playing ? '❚❚ Tạm dừng' : '▶ Phát', 'togglePlay()', 'primary') + btn('5 giây ⟳', 'seekBy(5)') +
    `<label class="meta">Tốc độ <select onchange="setRate(this.value)">${[0.75, 1, 1.25].map(r => `<option value="${r}" ${Number(ex.rate || 1) === r ? 'selected' : ''}>${r}×</option>`).join('')}</select></label>`;
}
window.startTimedAudio = () => { S.exam.audioStartedAt = Date.now(); saveExam(); player.playVideo(); drawAudioCtl(); };
window.togglePlay = () => { if (!player) return; player.getPlayerState() === 1 ? player.pauseVideo() : player.playVideo(); setTimeout(drawAudioCtl, 300); };
window.seekBy = s => { if (player) player.seekTo(Math.max(0, player.getCurrentTime() + s), true); };
window.setRate = r => { S.exam.rate = Number(r); saveExam(); if (player) player.setPlaybackRate(Number(r)); };

// ---------- Kết quả ----------
function renderResult() {
  const r = S.result;
  if (!r) { go('history'); return; }
  destroyPlayer();
  const l = r.lesson, sc = r.score;
  const qs = l.questions.map(q => ({ ...q, st: !q.da_chon ? 'blank' : q.da_chon === q.dap_an ? 'right' : 'wrong' }));
  const shown = S.showAll ? qs : qs.filter(q => q.st !== 'right');
  const seenGroup = {};
  const items = shown.map(q => {
    const g = q.ma_nhom ? l.groups.find(x => x.ma_nhom === q.ma_nhom) : null;
    let gHtml = '';
    if (g && !seenGroup[g.ma_nhom]) {
      seenGroup[g.ma_nhom] = true;
      gHtml = `<details class="panel review" open><summary><b>${esc(g.loai || 'Ngữ cảnh')} dùng chung</b></summary>${img(g.hinh_web, g.hinh_drive)}${g.noi_dung ? `<div class="passage">${md(g.noi_dung)}</div>` : ''}${g.transcript ? `<div class="transcript"><b>Transcript</b><br>${md(g.transcript)}</div>` : ''}${l.audio && g.audio_bat_dau != null ? btn('▶ Nghe lại đoạn này', `replay(${g.audio_bat_dau},${g.audio_ket_thuc || 'null'})`) : ''}</details>`;
    }
    const badge = { right: '<span class="chip ok">Đúng</span>', wrong: '<span class="chip bad">Sai</span>', blank: '<span class="chip gray">Bỏ trống</span>' }[q.st];
    const opts = q.options.map(o => {
      const cls = o.key === q.dap_an ? 'correct' : o.key === q.da_chon ? 'wrong' : '';
      const tags = (o.key === q.dap_an ? '<span class="tag" style="color:#1d6b3a">✓ Đáp án đúng</span>' : '') + (o.key === q.da_chon ? `<span class="tag" style="color:${o.key === q.dap_an ? '#1d6b3a' : '#a33a2f'}">● Bạn đã chọn</span>` : '');
      return `<div class="opt ${cls}"><b>${o.key}.</b> ${md(o.text)}${tags}${o.giai_thich ? `<div class="ex">${md(o.giai_thich)}</div>` : ''}</div>`;
    }).join('');
    const general = q.giai_thich_chung ? `<div class="general">${q.giai_thich_chung.split(' | ').map(md).join('<br>')}</div>` : '';
    const tr = q.transcript ? `<div class="transcript"><b>Transcript</b><br>${md(q.transcript)}</div>` : '';
    const rep = l.audio && q.audio_bat_dau != null ? btn('▶ Nghe lại câu này', `replay(${q.audio_bat_dau},${q.audio_ket_thuc || 'null'})`) : '';
    const teacher = (isTeacher() && q.nghi_van ? `<div class="flag"><b>Nghi vấn:</b> ${md(q.nghi_van)}</div>` : '');
    return gHtml + `<article class="panel review" id="q${esc(q.so_cau)}"><div class="row between"><strong>${q.part ? 'Part ' + esc(q.part) + ' · ' : ''}Câu ${esc(q.so_cau)}${q.dang ? ` <span class="chip">${esc(dangName(r, q.dang))}</span>` : ''}</strong>${badge}</div>
      ${img(q.hinh_web, q.hinh_drive)}${q.cau_hoi ? `<div class="q-text">${md(q.cau_hoi)}</div>` : ''}${!q.da_chon ? '<p class="meta">Bạn chưa chọn đáp án.</p>' : ''}${opts}${general}${tr}${rep}${teacher}</article>`;
  }).join('');
  const vids = l.videos || [];
  app.innerHTML = `<section class="panel"><h1 class="title">${esc(l.ten_bai)}</h1>
    <div class="meta">${esc(r.meta.che_do || '')} · ${esc(r.meta.thoi_gian || '')}${r.meta.thoi_gian_lam_giay ? ' · làm trong ' + fmtTime(r.meta.thoi_gian_lam_giay) : ''}</div>
    <div class="row" style="margin-top:10px"><span class="score">${sc.dung}/${sc.tong}</span><span class="chip ok">${sc.dung} đúng</span><span class="chip bad">${sc.sai} sai</span><span class="chip gray">${sc.bo_trong} bỏ trống</span></div>
    ${sc.diem_quy_doi != null ? `<div class="scaled"><b>Điểm ${esc(l.ky_nang)} quy đổi: ${sc.diem_quy_doi}/495</b><br><span class="meta">Điểm ước tính, mang tính tham khảo.</span></div>` : ''}
    ${vids.length ? `<p class="meta" style="margin-top:10px">Có video ELH chữa bài ở cuối trang. <a href="#videos" onclick="document.getElementById('videos').scrollIntoView({behavior:'smooth'});return false">Xuống video ↓</a></p>` : ''}
    ${l.audio ? '<div class="audio-bar"><div class="yt-wrap" id="rv-wrap" hidden><div id="yt-review"></div></div></div>' : ''}</section>
    ${diagnosis(r, qs)}
    <div id="next-links"></div>
    <section class="panel" style="margin-top:14px"><div class="row between"><b>Bảng câu hỏi</b><div class="legend meta"><span><i class="lg-c"></i>Đúng</span><span><i class="lg-w"></i>Sai</span><span><i></i>Bỏ trống</span></div></div>
    <div class="qnums">${qs.map(q => btn(esc(q.so_cau), `toQ('${esc(q.so_cau)}')`, q.st === 'right' ? 'c' : q.st === 'wrong' ? 'w' : 'b', `title="Câu ${esc(q.so_cau)}: ${q.st === 'right' ? 'đúng' : q.st === 'wrong' ? 'sai' : 'bỏ trống'}"`)).join('')}</div>
    <p class="meta" style="margin:0">Bấm vào số câu để xem lời giải câu đó.</p></section>
    <div class="row" style="margin-top:14px">${btn('Chỉ câu sai và bỏ trống', 'S.showAll=false;render()', S.showAll ? '' : 'active')}${btn('Xem tất cả câu', 'S.showAll=true;render()', S.showAll ? 'active' : '')}</div>
    ${items || '<div class="empty">Bạn đã trả lời đúng tất cả các câu. Bấm "Xem tất cả câu" để đọc lời giải.</div>'}
    <section class="panel videos" id="videos"><h2 style="margin-top:0">Video ELH chữa bài</h2>
    ${vids.length ? vids.map(v => `<a class="btn primary" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">▶ ${esc(v.label)} – mở trên YouTube</a>`).join('') : '<p class="meta">Bài này chưa có video chữa.</p>'}</section>
    <div class="row" style="margin-top:16px">${btn('Làm lại bài này', `openLesson('${esc(l.ma_bai)}')`)}${btn('Về ngân hàng đề', "go('bank')")}</div>`;
  drawNextLinks();
}
function drawNextLinks() {
  const box = $('#next-links'), r = S.result; if (!box || !r) return;
  const cur = S.lessons.find(x => x.ma_bai === r.lesson.ma_bai) || r.lesson, nx = nextPart(cur);
  const full = S.lessons.find(x => x.bo_de === cur.bo_de && String(x.test) === String(cur.test) && x.ky_nang === cur.ky_nang && String(x.part).toLowerCase() === 'full');
  const links = [];
  if (nx && nx.playable) links.push(btn(`Làm tiếp Part ${esc(nx.part)} →`, `openLesson('${esc(nx.ma_bai)}')`, 'primary'));
  if (full && full.playable && full.ma_bai !== cur.ma_bai) links.push(btn(`Làm ${esc(cur.ky_nang)} đầy đủ (cả ${full.so_cau} câu)`, `openLesson('${esc(full.ma_bai)}')`));
  box.innerHTML = links.length ? `<div class="row" style="margin-top:12px">${links.join('')}</div>` : '';
}
window.toQ = n => {
  let el = document.getElementById('q' + n);
  if (!el && !S.showAll) { S.showAll = true; render(); el = document.getElementById('q' + n); }
  if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600); }
};

// ---------- Nhận xét theo dạng câu ----------
const nk = s => String(s || '').trim().toLowerCase().normalize('NFC');
function dangName(r, d) { const g = r.goi_y || {}; return (g.ten_dang && g.ten_dang[nk(d)]) || d; }
function diagnosis(r, qs) {
  const g = r.goi_y || { videos: [] }, stats = {};
  qs.forEach(q => { if (!q.dang) return; const k = nk(q.dang); const s = stats[k] || (stats[k] = { key: q.dang, tong: 0, dung: 0, sai: [] }); s.tong++; if (q.st === 'right') s.dung++; else s.sai.push(q.so_cau); });
  const all = Object.values(stats).map(s => ({ ...s, pct: s.dung / s.tong, ten: dangName(r, s.key), nhom: (g.nhom || {})[nk(s.key)] || '' }));
  if (!all.length) return '';
  all.sort((a, b) => a.pct - b.pct || b.tong - a.tong);
  let weak = all.filter(s => s.tong >= 2 && s.pct < 0.6).slice(0, 5);
  if (!weak.length) weak = all.filter(s => s.sai.length).slice(0, 2);
  const strong = all.filter(s => s.tong >= 3 && s.pct >= 0.8);
  const vids = k => g.videos.filter(v => nk(v.dang) === nk(k));
  const reg = g.link_dang_ky ? `<a class="btn primary" href="${esc(g.link_dang_ky)}" target="_blank" rel="noopener noreferrer">Đăng ký khóa học ELH</a>` : '<span class="meta">Liên hệ ELH để đăng ký khóa học.</span>';
  let anyLocked = false;
  const weakHtml = weak.map(s => {
    const vs = vids(s.key).map(v => {
      if (v.khoa) { anyLocked = true; return `<span class="btn locked" title="Dành cho học viên ELH">🔒 ${esc(v.tieu_de)}</span>`; }
      return `<a class="btn" href="${esc(v.link)}" target="_blank" rel="noopener noreferrer">▶ ${esc(v.tieu_de)}</a>`;
    }).join('');
    return `<div class="weak"><div><b>${esc(s.ten)}</b>${s.nhom && s.nhom !== s.ten ? ` <span class="meta">· ${esc(s.nhom)}</span>` : ''} <span class="chip bad">${s.dung}/${s.tong} đúng</span>
      <div class="meta">Câu cần xem lại: ${s.sai.map(n => `<a href="#q${esc(n)}" onclick="toQ('${esc(n)}');return false">${esc(n)}</a>`).join(', ')}</div></div>${vs ? `<div class="row">${vs}</div>` : ''}</div>`;
  }).join('');
  const groups = [...new Set(weak.map(s => s.nhom).filter(Boolean))];
  const head = weak.length ? `Bạn đang yếu ở ${groups.length ? 'phần <b>' + groups.map(esc).join(', ') + '</b>, cụ thể là' : ''} các dạng: ${weak.map(s => `<b>${esc(s.ten)}</b>`).join(', ')}.` : 'Bạn làm tốt tất cả các dạng câu trong bài này.';
  const bar = s => `<div class="drow"><span>${esc(s.ten)}</span><span class="dbar"><i style="width:${Math.round(s.pct * 100)}%" class="${s.pct >= 0.8 ? 'hi' : s.pct >= 0.6 ? 'mid' : 'lo'}"></i></span><span class="meta">${s.dung}/${s.tong}</span></div>`;
  return `<section class="panel diag" style="margin-top:14px"><h2 style="margin-top:0">Nhận xét sau bài làm</h2><p>${head}${strong.length ? ` Làm tốt: ${strong.map(s => esc(s.ten)).join(', ')}.` : ''}</p>
    ${weakHtml}${anyLocked && !g.elh ? `<div class="flag">Video ôn tập theo dạng câu dành riêng cho học viên ELH. ${reg}</div>` : ''}
    <details><summary class="meta">Kết quả theo từng dạng câu (${all.length} dạng)</summary>${all.map(bar).join('')}</details></section>`;
}
window.replay = async (start, end) => {
  const a = S.result.lesson.audio; if (!a) return;
  $('#rv-wrap').hidden = false;
  if (!player) { await makePlayer('yt-review', { ...a, bat_dau: start, ket_thuc: end || a.ket_thuc }, { controls: true }); }
  player.seekTo(start, true); player.playVideo();
  $('#rv-wrap').scrollIntoView({ block: 'center', behavior: 'smooth' });
};

// ---------- Lịch sử ----------
async function renderHistory() {
  app.innerHTML = `<h1 class="title">Lịch sử làm bài</h1><div class="meta">Các lần nộp bài của ${esc(S.user.email)}</div>${loading()}`;
  try {
    const d = await api('history');
    if (S.page !== 'history') return;
    app.innerHTML = `<h1 class="title">Lịch sử làm bài</h1><div class="meta">Các lần nộp bài của ${esc(S.user.email)}</div><div class="grid" style="margin-top:14px">${d.items.map(h => `<article class="card"><div class="meta">${esc(h.thoi_gian)} · ${esc(h.che_do)}</div><h3>${esc(h.ten_bai)}</h3><p><b>${h.dung}/${h.tong}</b>${h.diem_quy_doi ? ` · quy đổi ${esc(h.diem_quy_doi)}/495` : ''}</p>${btn('Xem lại kết quả', `openReview('${esc(h.ma_lan_lam)}')`, 'primary')}</article>`).join('') || '<div class="empty">Chưa có lần làm bài nào.</div>'}</div>`;
  } catch (e) { app.innerHTML += `<div class="empty">${esc(e.message)}</div>`; }
}
window.openReview = async id => {
  app.innerHTML = loading('Đang mở kết quả…');
  try { const d = await api('review', { ma_lan_lam: id }); S.result = d.result; S.showAll = false; go('result'); }
  catch (e) { app.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
};

// ---------- Thư viện Speaking–Writing ----------
async function ensureLibrary() { if (!S.library) S.library = (await api('library')).items; return S.library; }
function docsForTab() {
  const out = [];
  S.library.forEach(r => {
    const ok = r.ky_nang === S.swTab || r.ky_nang === 'Cả hai';
    if (!ok) return;
    let d = out.find(x => x.name === r.ten_tai_lieu);
    if (!d) { d = { name: r.ten_tai_lieu, kinds: new Set(), files: [] }; out.push(d); }
    d.kinds.add(r.dang_bai); d.files.push(r);
  });
  return out;
}
async function renderSW() {
  app.innerHTML = `<h1 class="title">Tự học Speaking – Writing</h1>${loading()}`;
  try { await ensureLibrary(); } catch (e) { app.innerHTML += `<div class="empty">${esc(e.message)}</div>`; return; }
  if (S.page !== 'sw') return;
  const docs = docsForTab();
  app.innerHTML = `<h1 class="title">Tự học Speaking – Writing</h1><div class="meta">Chọn kỹ năng, đọc tài liệu ngay trên web hoặc mở trên Google Drive</div>
    <div class="row" style="margin:14px 0">${['Speaking', 'Writing'].map(t => btn(t, `S.swTab='${t}';render()`, S.swTab === t ? 'active' : '')).join('')}</div>
    <div class="grid">${docs.map((d, i) => `<article class="card"><div>${[...d.kinds].filter(Boolean).map(k => `<span class="chip">${esc(k)}</span>`).join('')}</div><h3>${esc(d.name)}</h3><p class="meta">${d.files.length} tài liệu</p>
      <div class="row">${btn('Đọc trên web', `openReader(${i})`, 'primary')}<a class="btn" href="${esc(d.files[0].link)}" target="_blank" rel="noopener noreferrer">Mở trên Drive</a></div></article>`).join('') || '<div class="empty">Chưa có tài liệu cho kỹ năng này.</div>'}</div>`;
}
window.openReader = i => { S.readerDoc = docsForTab()[i]; S.readerFile = 0; go('reader'); };
function previewUrl(link) {
  const id = driveId(link);
  if (/\/folders\//.test(link)) return 'https://drive.google.com/embeddedfolderview?id=' + id + '#grid';
  if (/docs\.google\.com\/(document|presentation|spreadsheets)/.test(link)) return link.replace(/\/(edit|view)[^/]*$/, '/preview');
  return id ? 'https://drive.google.com/file/d/' + id + '/preview' : link;
}
function renderReader() {
  const d = S.readerDoc; if (!d) { go('sw'); return; }
  const f = d.files[S.readerFile];
  app.innerHTML = btn('← Về thư viện ' + esc(S.swTab), "go('sw')") + `<section class="panel reader" style="margin-top:12px"><h1 class="title">${esc(d.name)}</h1>
    <div class="row">${d.files.length > 1 ? `<label class="meta">Chọn tài liệu <select onchange="S.readerFile=this.selectedIndex;render()">${d.files.map((x, j) => `<option ${j === S.readerFile ? 'selected' : ''}>${esc(x.ten_file)}</option>`).join('')}</select></label>` : `<b>${esc(f.ten_file)}</b>`}
    <a class="btn" href="${esc(f.link)}" target="_blank" rel="noopener noreferrer">Mở trên Google Drive</a></div>
    <iframe src="${esc(previewUrl(f.link))}" title="${esc(f.ten_file)}" allow="autoplay" allowfullscreen></iframe>
    <p class="meta">Nếu khung trên báo "Cần quyền truy cập", Gmail của bạn chưa được chia sẻ tài liệu này. Hãy báo ELH để được cấp quyền.</p></section>`;
}

// ---------- Khu giáo viên ----------
async function renderTeacher() {
  if (!isTeacher()) { go('home'); return; }
  app.innerHTML = `<h1 class="title">Khu giáo viên</h1>${loading('Đang kiểm tra dữ liệu Sheet…')}`;
  try { S.check = await api('validate'); } catch (e) { app.innerHTML += `<div class="empty">${esc(e.message)}</div>`; return; }
  if (S.page !== 'teacher') return;
  const c = S.check, by = {};
  c.issues.forEach(x => (by[x.ma_bai] = by[x.ma_bai] || []).push(x));
  const nErr = c.issues.filter(x => x.level === 'error').length, nWarn = c.issues.filter(x => x.level === 'warn').length;
  const withContent = c.lessons.filter(l => l.has_content || (by[l.ma_bai] || []).some(x => x.level !== 'info'));
  const waiting = c.lessons.filter(l => !withContent.includes(l));
  const block = l => {
    const list = (by[l.ma_bai] || []).sort((a, b) => ['error', 'warn', 'info'].indexOf(a.level) - ['error', 'warn', 'info'].indexOf(b.level));
    const lesson = S.lessons.find(x => x.ma_bai === l.ma_bai);
    return `<article class="card"><div><span class="chip ${l.trang_thai === 'Đã duyệt' ? 'ok' : 'gray'}">${esc(l.trang_thai)}</span>${l.demo ? '<span class="chip warn">Bài demo</span>' : ''}${l.serious ? '<span class="chip bad">Học viên chưa làm được</span>' : ''}</div>
      <h3>${esc(l.ten_bai)}</h3><p class="meta">${esc(l.ma_bai)} · ${l.so_cau} câu · ${l.videos} video chữa</p>
      ${list.map(x => `<div class="issue ${x.level}">${{ error: 'Lỗi', warn: 'Cần sửa', info: 'Ghi chú' }[x.level]}: ${esc(x.msg)}</div>`).join('') || '<div class="issue info">Không có vấn đề.</div>'}
      ${lesson && lesson.playable ? `<div class="row" style="margin-top:8px">${btn('Làm thử', `openLesson('${esc(l.ma_bai)}')`, 'primary')}</div>` : ''}</article>`;
  };
  app.innerHTML = `<h1 class="title">Khu giáo viên</h1><div class="meta">Kiểm tra lúc ${esc(c.checked_at)} · dữ liệu đọc trực tiếp từ Google Sheet</div>
    <div class="row" style="margin:12px 0"><span class="chip bad">${nErr} lỗi chặn bài</span><span class="chip warn">${nWarn} cần sửa</span><span class="chip">${c.flagged.length} câu nghi vấn</span>${btn('Kiểm tra lại', 'reloadCatalog()')}${btn('⇪ Tải đề từ file Word', "go('upload')", 'primary')}</div>
    <p class="meta">"Lỗi" làm bài bị khóa với mọi người cho tới khi sửa. Học viên chỉ thấy bài "Đã duyệt"; bài "Sẵn sàng thử" chỉ giáo viên làm thử được.</p>
    <h2>Bài đã có nội dung</h2><div class="grid">${withContent.map(block).join('') || '<div class="empty">Chưa có bài nào có câu hỏi.</div>'}</div>
    ${c.flagged.length ? `<h2>Câu nghi vấn chờ duyệt</h2><div class="panel">${c.flagged.map(x => `<div class="issue warn"><b>${esc(x.ma_bai)} · Câu ${esc(x.so_cau)}:</b> ${esc(x.nghi_van)}</div>`).join('')}</div>` : ''}
    <h2>Bài chờ nội dung (${waiting.length})</h2><div class="panel">${waiting.map(l => `<div class="issue info"><b>${esc(l.ten_bai)}</b> · ${esc(l.ma_bai)} · ${(by[l.ma_bai] || []).map(x => esc(x.msg)).join(' ')}</div>`).join('') || '<p class="meta">Không có.</p>'}</div>`;
}
window.reloadCatalog = async () => { const d = await api('catalog'); S.lessons = d.lessons; S.library = null; render(); };

// ---------- Khởi động ----------
window.addEventListener('beforeunload', () => { if (S.exam) saveExam(); });
(function init() {
  if (!CFG.API_URL || CFG.API_URL.startsWith('DIEN_')) { showGate('<div class="alert">Web chưa được cấu hình: điền API_URL và GOOGLE_CLIENT_ID trong file config.js.</div>', false); return; }
  const saved = store.get('elh-token', null);
  if (saved && saved.token && saved.exp > Date.now() + 60000) { S.token = saved.token; boot(); }
  else { store.set('elh-token', null); showGate(); }
})();

// ---------- Tải đề từ Word (nạp khi cần) ----------
function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
async function openUploader() {
  if (!isTeacher()) { go('home'); return; }
  if (!window.renderUpload || !window.JSZip) {
    app.innerHTML = loading('Đang mở công cụ tải đề…');
    try {
      if (!window.JSZip) { try { await loadScript('vendor/jszip.min.js'); } catch { try { await loadScript('jszip.min.js'); } catch { await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'); } } }
      await loadScript('upload.js');
    }
    catch { app.innerHTML = '<div class="empty">Không tải được công cụ. Kiểm tra đã đưa đủ file upload.js và thư mục vendor lên GitHub.</div>'; return; }
  }
  if (S.page === 'upload') window.renderUpload();
}
