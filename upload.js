/* ELH TOEIC Practice – Tải đề từ file Word (Khu giáo viên). Đọc .docx ngay trên trình duyệt, ảnh lưu vào Drive trung tâm. */
'use strict';
const UP = { file: null, parsed: null, target: '', replace: true, meta: {}, busy: false, log: '' };
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', emf: 'image/emf', wmf: 'image/wmf' };

// ---------- 1. Đọc file Word thành các đoạn ----------
async function readDocx(file) {
  const zip = await JSZip.loadAsync(file);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('File không phải Word (.docx). Nếu là Google Tài liệu: Tệp → Tải xuống → Microsoft Word (.docx).');
  const doc = new DOMParser().parseFromString(await docFile.async('string'), 'application/xml');
  const rels = {};
  const relFile = zip.file('word/_rels/document.xml.rels');
  if (relFile) {
    const rx = new DOMParser().parseFromString(await relFile.async('string'), 'application/xml');
    [...rx.getElementsByTagName('Relationship')].forEach(r => { rels[r.getAttribute('Id')] = r.getAttribute('Target'); });
  }
  const images = {}; // rid -> {name, mime, blob, url}
  async function image(rid) {
    if (images[rid]) return images[rid];
    let target = rels[rid] || ''; target = target.replace(/^\/?word\//, '').replace(/^\//, '');
    const f = zip.file('word/' + target) || zip.file(target);
    if (!f) return null;
    const ext = (target.split('.').pop() || '').toLowerCase();
    const blob = new Blob([await f.async('uint8array')], { type: MIME[ext] || 'application/octet-stream' });
    images[rid] = { rid, name: target.split('/').pop(), mime: MIME[ext] || 'application/octet-stream', blob, url: URL.createObjectURL(blob), ok: /png|jpe?g|gif|bmp|webp/.test(ext) };
    return images[rid];
  }
  const paras = [];
  let autoNumbered = 0;
  async function readPara(p, prefixCells) {
    const tokens = []; // {t:'text', text, hl, b, i} | {t:'img', rid}
    if (p.getElementsByTagNameNS(W_NS, 'numPr').length) autoNumbered++;
    const walk = async node => {
      for (const ch of node.childNodes) {
        if (ch.nodeType !== 1) continue;
        const ln = ch.localName;
        if (ln === 'r') {
          const rPr = ch.getElementsByTagNameNS(W_NS, 'rPr')[0];
          const flag = name => { const e = rPr && rPr.getElementsByTagNameNS(W_NS, name)[0]; if (!e) return false; const v = e.getAttributeNS(W_NS, 'val') || e.getAttribute('w:val'); return !(v === '0' || v === 'false' || v === 'none'); };
          let hl = flag('highlight');
          const shd = rPr && rPr.getElementsByTagNameNS(W_NS, 'shd')[0];
          if (!hl && shd) { const fill = (shd.getAttributeNS(W_NS, 'fill') || shd.getAttribute('w:fill') || '').toLowerCase(); hl = /^(ffff00|ffff..|fff2cc|ffe599|fef200)$/.test(fill); }
          const b = flag('b'), i = flag('i');
          for (const rc of ch.childNodes) {
            if (rc.nodeType !== 1) continue;
            if (rc.localName === 't') tokens.push({ t: 'text', text: rc.textContent, hl, b, i });
            else if (rc.localName === 'tab') tokens.push({ t: 'text', text: '\t', hl, b: false, i: false });
            else if (rc.localName === 'br' || rc.localName === 'cr') tokens.push({ t: 'text', text: '\n', hl: false, b: false, i: false });
            else if (rc.localName === 'drawing' || rc.localName === 'pict' || rc.localName === 'object') {
              const blips = [...rc.getElementsByTagNameNS(A_NS, 'blip')].map(x => x.getAttributeNS(R_NS, 'embed') || x.getAttribute('r:embed'));
              const vml = [...rc.getElementsByTagName('v:imagedata')].map(x => x.getAttribute('r:id'));
              for (const rid of blips.concat(vml).filter(Boolean)) { const im = await image(rid); if (im) tokens.push({ t: 'img', rid }); }
            }
          }
        } else if (ln === 'hyperlink' || ln === 'smartTag' || ln === 'ins' || ln === 'sdt' || ln === 'sdtContent' || ln === 'fldSimple') await walk(ch);
      }
    };
    await walk(p);
    if (prefixCells) tokens.unshift(...prefixCells);
    paras.push(tokens);
  }
  async function walkBlock(node) {
    for (const ch of node.childNodes) {
      if (ch.nodeType !== 1) continue;
      if (ch.localName === 'p') await readPara(ch);
      else if (ch.localName === 'tbl') {
        // Bảng: mỗi hàng thành một dòng, các ô ngăn bằng " | "
        for (const tr of [...ch.childNodes].filter(x => x.localName === 'tr')) {
          const row = [];
          for (const tc of [...tr.childNodes].filter(x => x.localName === 'tc')) {
            const before = paras.length;
            await walkBlock(tc);
            const cell = paras.splice(before).map(t => t).flat();
            if (row.length) row.push({ t: 'text', text: ' | ', hl: false });
            row.push(...cell);
          }
          paras.push(row);
        }
      } else if (ch.localName === 'sdt' || ch.localName === 'sdtContent' || ch.localName === 'customXml') await walkBlock(ch);
    }
  }
  await walkBlock(doc.getElementsByTagNameNS(W_NS, 'body')[0]);
  return { paras, images, autoNumbered };
}

// ---------- 2. Hiểu nội dung: nhóm, câu, phương án, đáp án, lời giải ----------
function plain(tokens) { return tokens.filter(x => x.t === 'text').map(x => x.text).join(''); }
function rich(tokens, from = 0, to = Infinity) {
  // giữ **đậm**, *nghiêng*, ảnh [[hinh:rid]]
  let out = '', pos = 0;
  for (const tk of tokens) {
    if (tk.t === 'img') { if (pos >= from && pos <= to) out += `[[hinh:${tk.rid}]]`; continue; }
    const s = tk.text, a = Math.max(from, pos), b = Math.min(to, pos + s.length);
    if (b > a) {
      let part = s.slice(a - pos, b - pos).replace(/\n/g, '<br>');
      if (part.trim() && tk.b) part = part.replace(/^(\s*)(.*?)(\s*)$/s, '$1**$2**$3');
      else if (part.trim() && tk.i) part = part.replace(/^(\s*)(.*?)(\s*)$/s, '$1*$2*$3');
      out += part;
    }
    pos += s.length;
  }
  return out.replace(/\*\*\*\*/g, '').replace(/\t+/g, ' ').replace(/ {2,}/g, ' ').trim();
}
function hlMask(tokens) { const m = []; tokens.forEach(tk => { if (tk.t === 'text') for (const c of tk.text) m.push(!!tk.hl && c.trim() !== ''); }); return m; }

const RX = {
  question: /^\s*(\d{1,3})\s*[.)]\s*(.*)$/s,
  group: /^\s*(\[\s*NH[ÓO]M\s*\]|NH[ÓO]M\s*:)\s*(.*)$/i,
  questionsRange: /^\s*Questions?\s+\d{1,3}\s*(-|–|—|to|and)\s*\d{1,3}\b/i,
  option: /(^|\s)\(?([A-D])\s*[.)](?:\s+|$)/g,
  heading: /^\s*(PART\s+[1-7]\b|Directions\s*:|READING TEST|LISTENING TEST)/i,
  field: /^\s*(Giải thích\s*(chung|[A-D](?![\p{L}]))|Chủ đề|Transcript|Nghi vấn|Đáp án|Phần)\s*:?\s*(.*)$/isu,
  keyHeader: /^\s*(BẢNG\s+)?ĐÁP\s+ÁN\s*:?\s*$|^\s*ANSWER\s+KEY\s*$/i,
  keyPairs: /(\d{1,3})\s*[-.:)]?\s*\(?\s*([A-D])\s*\)?(?=\s|$|[,;])/g
};
function splitOptions(text) {
  // Trả về [{key, start, end}] nếu dòng bắt đầu bằng A./(A)… và các chữ cái nối tiếp nhau
  const found = [];
  RX.option.lastIndex = 0; let m;
  while ((m = RX.option.exec(text))) found.push({ key: m[2], at: m.index + m[1].length, textStart: m.index + m[0].length });
  if (!found.length || found[0].at > 0) return null;
  const seq = [];
  let expect = found[0].key.charCodeAt(0);
  for (const f of found) { if (f.key.charCodeAt(0) === expect) { seq.push(f); expect++; } }
  return seq.map((f, i) => ({ key: f.key, start: f.textStart, end: i + 1 < seq.length ? seq[i + 1].at : text.length }));
}

// Số đầu dòng là câu hỏi mới chỉ khi tăng dần (tránh nhầm danh sách 1., 2. trong đoạn văn Part 7)
function isQuestionNumber(n, group, questions) {
  if (group && group._range) return n >= group._range[0] && n <= group._range[1];
  const last = questions.length ? Number(questions[questions.length - 1].so_cau) : 0;
  return !questions.length || n > last;
}
function parseDoc(read) {
  const groups = [], questions = [], skipped = [], warnings = [];
  let group = null, q = null, field = null, pendingImgs = [], inKey = false, gid = 0;
  const keyFromTable = {};
  const fieldMap = { 'chủ đề': 'chu_de', 'transcript': 'transcript', 'nghi vấn': 'nghi_van' };
  const append = (obj, key, val) => { if (!val) return; obj[key] = obj[key] ? obj[key] + '<br>' + val : val; };
  for (const tokens of read.paras) {
    const text = plain(tokens);
    const imgs = tokens.filter(t => t.t === 'img');
    if (!text.trim() && !imgs.length) continue;
    if (!text.trim() && imgs.length) { // dòng chỉ có ảnh
      const tag = imgs.map(t => `[[hinh:${t.rid}]]`).join(' ');
      if (q && !q._optsDone) append(q, 'cau_hoi', tag);
      else if (group && !q) append(group, 'noi_dung', tag);
      else if (field && q) append(q, field, tag);
      else pendingImgs.push(tag);
      continue;
    }
    if (inKey || RX.keyHeader.test(text)) {
      inKey = true; let m; RX.keyPairs.lastIndex = 0;
      while ((m = RX.keyPairs.exec(text))) keyFromTable[m[1]] = m[2];
      continue;
    }
    let m;
    if (RX.heading.test(text) && !(m = text.match(RX.question))) { skipped.push(text); field = null; continue; }
    if ((m = text.match(RX.group)) || RX.questionsRange.test(text)) {
      gid++; group = { ma_nhom: 'G' + gid, loai: m ? (m[2].trim() || 'Đoạn văn') : 'Đoạn văn', noi_dung: m ? '' : rich(tokens), transcript: '' };
      const rg = text.match(/(\d{1,3})\s*(?:-|–|—|to|and)\s*(\d{1,3})/);
      if (!m && rg) group._range = [Number(rg[1]), Number(rg[2])];
      groups.push(group); q = null; field = null; continue;
    }
    if ((m = text.match(RX.question)) && isQuestionNumber(Number(m[1]), group, questions)) {
      const lead = text.indexOf(m[2]) >= 0 ? text.length - m[2].length : text.length;
      q = { so_cau: m[1], cau_hoi: rich(tokens, lead), _group: group, _optsDone: false, _hl: {} };
      if (pendingImgs.length) { q.cau_hoi = pendingImgs.join(' ') + (q.cau_hoi ? '<br>' + q.cau_hoi : ''); pendingImgs = []; }
      questions.push(q); field = null; continue;
    }
    if ((m = text.match(RX.field))) {
      const label = m[1].toLowerCase().replace(/\s+/g, ' ');
      const value = rich(tokens, text.length - m[3].length);
      if (label.startsWith('phần')) continue;
      if (label.startsWith('đáp án')) { const k = (m[3].match(/[A-D]/i) || [])[0]; if (q && k) q.dap_an_text = k.toUpperCase(); field = null; continue; }
      if (!q && group && label === 'transcript') { field = 'g_transcript'; group.transcript = value; continue; }
      if (!q) { skipped.push(text); continue; }
      if (label.startsWith('giải thích')) { field = m[2].toLowerCase() === 'chung' ? 'giai_thich_chung' : 'giai_thich_' + m[2].toUpperCase(); }
      else field = fieldMap[label];
        q[field] = value; q._optsDone = true;
      if (field === 'chu_de') field = null; // chủ đề chỉ một dòng
      continue;
    }
    const opts = q && !field ? splitOptions(text) : null;
    if (opts && opts.length) {
      const mask = hlMask(tokens);
      for (const o of opts) {
        q[o.key] = rich(tokens, o.start, o.end).replace(/<br>$/, '');
        q._keys = (q._keys || []).concat(o.key);
        if (mask.slice(o.start - 3 < 0 ? 0 : o.start - 3, o.end).some(Boolean)) q._hl[o.key] = true;
      }
      continue;
    }
    // dòng thường
    if (q && field) { if (field === 'g_transcript') append(group, 'transcript', rich(tokens)); else append(q, field, rich(tokens)); continue; }
    if (q && !q._keys) { append(q, 'cau_hoi', rich(tokens)); continue; }
    if (!q && group) { if (field === 'g_transcript') append(group, 'transcript', rich(tokens)); else append(group, 'noi_dung', rich(tokens)); continue; }
    if (q && q._keys && !field) { warnings.push(`Câu ${q.so_cau}: dòng "${text.slice(0, 60)}" nằm sau phương án nhưng không có nhãn (Giải thích…, Transcript:) nên bị bỏ qua.`); continue; }
    skipped.push(text);
  }
  // hoàn thiện
  const errors = [];
  const nums = {};
  questions.forEach(q => {
    q.ma_nhom = q._group ? q._group.ma_nhom : '';
    const keys = q._keys || [];
    const hls = Object.keys(q._hl);
    q.dap_an = q.dap_an_text || keyFromTable[q.so_cau] || (hls.length === 1 ? hls[0] : '');
    if (!q.dap_an_text && !keyFromTable[q.so_cau] && hls.length > 1) errors.push(`Câu ${q.so_cau}: tô vàng ${hls.length} phương án (${hls.join(', ')}).`);
    if (keys.length && keys.every(k => !q[k])) { q.so_phuong_an = keys.length; }
    if (nums[q.so_cau]) errors.push(`Câu ${q.so_cau} bị trùng số câu.`);
    nums[q.so_cau] = true;
    if (keys.length < 2) errors.push(`Câu ${q.so_cau}: không đọc được phương án A, B, C, D. Mỗi phương án cần bắt đầu bằng "A." hoặc "(A)".`);
    if (!q.dap_an) errors.push(`Câu ${q.so_cau}: chưa có đáp án (tô vàng phương án đúng, hoặc thêm dòng "Đáp án: B").`);
    else if (keys.indexOf(q.dap_an) < 0) errors.push(`Câu ${q.so_cau}: đáp án ${q.dap_an} không có trong các phương án.`);
    const missEx = keys.filter(k => !q['giai_thich_' + k]);
    if (missEx.length) warnings.push(`Câu ${q.so_cau}: thiếu giải thích phương án ${missEx.join(', ')}.`);
    if (!q.chu_de) warnings.push(`Câu ${q.so_cau}: chưa có Chủ đề.`);
    delete q._group; delete q._hl; delete q.dap_an_text; delete q._optsDone;
  });
  groups.forEach(g => delete g._range);
  if (read.autoNumbered) warnings.push(`File có ${read.autoNumbered} đoạn dùng đánh số tự động của Word. Web không đọc được số tự động: hãy gõ số câu (101., 102.) và chữ A., B. bằng tay nếu thấy thiếu câu.`);
  const usedImgs = new Set();
  const scan = s => String(s || '').replace(/\[\[hinh:([\w.\-]+)\]\]/g, (_, rid) => { usedImgs.add(rid); return ''; });
  questions.forEach(q => Object.values(q).forEach(scan)); groups.forEach(g => Object.values(g).forEach(scan));
  [...usedImgs].forEach(rid => { const im = read.images[rid]; if (im && !im.ok) errors.push(`Ảnh ${im.name} là dạng ${im.mime} – web chưa hiện được. Hãy chèn lại ảnh dạng PNG/JPG.`); });
  return { groups, questions, skipped, warnings, errors, images: read.images, usedImgs: [...usedImgs] };
}

// ---------- 3. Giao diện ----------
function previewMd(s) { // thay ảnh tạm bằng ảnh xem trước
  return md(String(s || '').replace(/\[\[hinh:([\w.\-]+)\]\]/g, (_, rid) => UP.parsed && UP.parsed.images[rid] ? `[[hinh:${UP.parsed.images[rid].url}]]` : ''));
}
function lessonOptions() {
  const ls = [...S.lessons].sort((a, b) => a.ma_bai.localeCompare(b.ma_bai, 'vi', { numeric: true }));
  return `<option value="">– Chọn bài –</option><option value="__new" ${UP.target === '__new' ? 'selected' : ''}>+ Tạo bài mới…</option>` +
    ls.filter(l => String(l.part).toLowerCase() !== 'full').map(l => `<option value="${esc(l.ma_bai)}" ${UP.target === l.ma_bai ? 'selected' : ''}>${esc(l.ten_bai)} (${esc(l.ma_bai)})${l.has_content ? ' – đã có ' + l.so_cau + ' câu' : ''}</option>`).join('');
}
function newLessonForm() {
  const m = UP.meta, inp = (k, label, ph = '', type = 'text') => `<label class="meta">${label}<input type="${type}" value="${esc(m[k] || '')}" placeholder="${esc(ph)}" oninput="UP.meta['${k}']=this.value" style="padding:8px;border:1px solid #d9e4ef;border-radius:8px;font:inherit"></label>`;
  return `<div class="filters">${inp('ma_bai', 'Mã bài (không dấu)', 'ví dụ HACKERS-T1-R-P5')}${inp('bo_de', 'Bộ đề', 'ví dụ Hackers 3')}${inp('test', 'Test', '1')}
    <label class="meta">Kỹ năng<select onchange="UP.meta.ky_nang=this.value"><option value="">–</option>${['Reading', 'Listening'].map(x => `<option ${m.ky_nang === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    ${inp('part', 'Part', '5')}${inp('ten_bai', 'Tên bài', 'Hackers 3 · Test 1 · Part 5')}${inp('thoi_luong_phut', 'Thời lượng (phút)', '', 'number')}${inp('audio_url', 'Link audio (bài Listening)', 'ví dụ Practice1_Part1.mp3 hoặc link YouTube')}</div>`;
}
window.renderUpload = function () {
  if (!isTeacher()) { go('home'); return; }
  const p = UP.parsed, cur = S.lessons.find(l => l.ma_bai === UP.target);
  let preview = '';
  if (p) {
    const ok = !p.errors.length;
    preview = `<section class="panel" style="margin-top:14px"><h2 style="margin-top:0">Xem trước: ${esc(UP.file.name)}</h2>
      <div class="row"><span class="chip">${p.questions.length} câu</span><span class="chip">${p.groups.length} đoạn/nhóm dùng chung</span><span class="chip">${p.usedImgs.length} ảnh</span>
      <span class="chip ${p.errors.length ? 'bad' : 'ok'}">${p.errors.length} lỗi</span><span class="chip warn">${p.warnings.length} lưu ý</span></div>
      ${p.errors.map(e => `<div class="issue error">Lỗi: ${esc(e)}</div>`).join('')}
      ${p.warnings.slice(0, 40).map(e => `<div class="issue warn">Lưu ý: ${esc(e)}</div>`).join('')}${p.warnings.length > 40 ? `<p class="meta">… và ${p.warnings.length - 40} lưu ý khác.</p>` : ''}
      ${p.skipped.length ? `<details style="margin-top:8px"><summary class="meta">${p.skipped.length} dòng không thuộc câu nào nên bỏ qua (tiêu đề, hướng dẫn…)</summary>${p.skipped.map(s => `<div class="issue info">${esc(s.slice(0, 160))}</div>`).join('')}</details>` : ''}
      <div class="row" style="margin-top:14px">${btn(UP.busy ? 'Đang lưu…' : 'Lưu lên web', 'saveUpload()', 'primary', ok && UP.target && !UP.busy ? '' : 'disabled')}<span class="meta">${!UP.target ? 'Chọn bài ở trên trước khi lưu.' : !ok ? 'Sửa hết lỗi trong file Word rồi chọn lại file.' : ''}</span></div>
      <div id="up-log" class="meta" style="margin-top:8px">${esc(UP.log)}</div></section>
      ${p.groups.map(g => `<details class="panel review"><summary><b>Nhóm ${esc(g.ma_nhom)} · ${esc(g.loai)}</b> (${p.questions.filter(q => q.ma_nhom === g.ma_nhom).map(q => q.so_cau).join(', ')})</summary><div class="passage">${previewMd(g.noi_dung)}</div>${g.transcript ? `<div class="transcript"><b>Transcript</b><br>${previewMd(g.transcript)}</div>` : ''}</details>`).join('')}
      ${p.questions.map(q => `<article class="panel review"><div class="row between"><strong>Câu ${esc(q.so_cau)}</strong>${q.dap_an ? `<span class="chip ok">Đáp án ${esc(q.dap_an)}</span>` : '<span class="chip bad">Chưa có đáp án</span>'}</div>
        ${q.cau_hoi ? `<div class="q-text">${previewMd(q.cau_hoi)}</div>` : ''}
        ${(q._keys || []).map(k => `<div class="opt ${k === q.dap_an ? 'correct' : ''}"><b>${k}.</b> ${previewMd(q[k])}${q['giai_thich_' + k] ? `<div class="ex">${previewMd(q['giai_thich_' + k])}</div>` : ''}</div>`).join('')}
        ${q.giai_thich_chung ? `<div class="general">${previewMd(q.giai_thich_chung)}</div>` : ''}${q.transcript ? `<div class="transcript"><b>Transcript</b><br>${previewMd(q.transcript)}</div>` : ''}
        ${q.chu_de ? `<p class="meta">Chủ đề: ${esc(q.chu_de)}</p>` : ''}${q.nghi_van ? `<div class="flag">Nghi vấn: ${previewMd(q.nghi_van)}</div>` : ''}</article>`).join('')}`;
  }
  app.innerHTML = btn('← Khu giáo viên', "go('teacher')") + `<section class="panel" style="margin-top:12px"><h1 class="title">Tải đề từ file Word</h1>
    <p class="meta">Mỗi file là một bài (một Part). Ảnh trong file được lưu vào Google Drive trung tâm. Định dạng xem trong <a href="mau-de-toeic.docx" download>file Word mẫu</a>.</p>
    <div class="filters"><label class="meta">Đưa vào bài<select onchange="UP.target=this.value;renderUpload()" style="min-width:280px">${lessonOptions()}</select></label>
    <label class="meta">File Word (.docx)<input type="file" accept=".docx" onchange="pickDocx(this.files[0])"></label></div>
    ${UP.target === '__new' ? newLessonForm() : ''}
    ${cur && cur.has_content ? `<label class="row" style="margin-top:6px"><input type="checkbox" ${UP.replace ? 'checked' : ''} onchange="UP.replace=this.checked"> Thay toàn bộ ${cur.so_cau} câu đang có của bài này bằng nội dung file mới</label>` : ''}
    </section>${preview}`;
};
window.pickDocx = async function (file) {
  if (!file) return;
  UP.file = file; UP.parsed = null; UP.log = '';
  app.insertAdjacentHTML('beforeend', `<div class="panel" id="up-reading">${loading('Đang đọc file Word…')}</div>`);
  try {
    UP.parsed = parseDoc(await readDocx(file));
    // Mỗi file mới: tự chọn bài theo tên file (vd "Test1_Part7"); không đoán được thì bắt chọn lại, tránh ghi nhầm vào bài của file trước
    if (UP.target !== '__new') {
      UP.target = '';
      const m = file.name.match(/T(?:EST)?\s*-?\s*(\d+).*P(?:ART)?\s*-?\s*(\d)/i);
      if (m) { const c = S.lessons.find(l => String(l.test) === m[1] && String(l.part) === m[2] && l.ky_nang === (Number(m[2]) <= 4 ? 'Listening' : 'Reading') && l.bo_de === 'ETS 2026'); if (c) UP.target = c.ma_bai; }
    }
  } catch (e) { toast(e.message || 'Không đọc được file.'); }
  renderUpload();
};
function blobToBase64(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); }); }
window.saveUpload = async function () {
  const p = UP.parsed; if (!p || UP.busy) return;
  let maBai = UP.target, lessonMeta = null;
  if (maBai === '__new') {
    const m = UP.meta; maBai = String(m.ma_bai || '').trim();
    if (!/^[\w\-]+$/.test(maBai) || !m.ky_nang || !m.ten_bai) { toast('Bài mới cần mã bài (không dấu), kỹ năng và tên bài.'); return; }
    if (S.lessons.some(l => l.ma_bai === maBai)) { toast('Mã bài này đã có. Chọn bài đó trong danh sách.'); return; }
    lessonMeta = { ...m };
  }
  const cur = S.lessons.find(l => l.ma_bai === maBai);
  if (cur && cur.has_content && UP.replace && !confirm(`Thay ${cur.so_cau} câu đang có của "${cur.ten_bai}" bằng ${p.questions.length} câu trong file? Không hoàn tác được.`)) return;
  UP.busy = true; renderUpload();
  const log = t => { UP.log = t; const el = document.getElementById('up-log'); if (el) el.textContent = t; };
  try {
    const urls = {};
    for (let i = 0; i < p.usedImgs.length; i++) {
      const im = p.images[p.usedImgs[i]];
      log(`Đang lưu ảnh ${i + 1}/${p.usedImgs.length} lên Drive…`);
      const r = await api('uploadImage', { name: maBai + '-' + im.name, mime: im.mime, data: await blobToBase64(im.blob) });
      urls[im.rid] = r.url;
    }
    const fix = s => String(s || '').replace(/\[\[hinh:([\w.\-]+)\]\]/g, (_, rid) => urls[rid] ? `[[hinh:${urls[rid]}]]` : '');
    const clean = o => { const r = {}; Object.keys(o).forEach(k => { if (!k.startsWith('_')) r[k] = fix(o[k]); }); return r; };
    const prefix = maBai + '-';
    const groups = p.groups.map(g => ({ ...clean(g), ma_nhom: prefix + g.ma_nhom }));
    const questions = p.questions.map(q => { const c = clean(q); if (c.ma_nhom) c.ma_nhom = prefix + c.ma_nhom; return c; });
    log('Đang ghi câu hỏi vào Sheet…');
    const r = await api('importLesson', { ma_bai: maBai, replace: !!(cur && cur.has_content && UP.replace), lesson: lessonMeta, groups, questions });
    const d = await api('catalog'); S.lessons = d.lessons;
    UP.busy = false; UP.parsed = null; UP.file = null; UP.log = ''; UP.target = ''; UP.meta = {};
    app.innerHTML = btn('← Khu giáo viên', "go('teacher')") + `<section class="panel" style="margin-top:12px"><h1 class="title">Đã lưu ${r.saved} câu vào bài ${esc(r.ma_bai)}</h1>
      <p>Bài đang ở trạng thái <b>Sẵn sàng thử</b>: chỉ giáo viên làm được. Làm thử xong, đổi cột trang_thai trong tab Bai thành <b>Đã duyệt</b> để mở cho học viên.</p>
      <div class="row">${btn('Làm thử bài này', `openLesson('${esc(r.ma_bai)}')`, 'primary')}${btn('Tải thêm file khác', "UP.target='';go('upload')")}${btn('Kiểm tra dữ liệu', "go('teacher')")}</div></section>`;
  } catch (e) {
    UP.busy = false; UP.log = 'Chưa lưu xong: ' + e.message; renderUpload();
  }
};
