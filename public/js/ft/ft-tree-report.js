// 倒木報告の画面(仕様 docs/ft-funcspec-share.md の 2)。起動時画面の「倒木報告」から開く。
// 報告者・報告日・場所・写真・報告内容を入れて「送信」すると、サーバー(ft-server.js)に保存され、
// 登録された利用者が「報告書作成」(ft-report-start.js)で使える。
// 自分が送った倒木報告は、「送った倒木報告を修正・削除」の一覧から選んで、直す・消すことができる。
// - 使うにはログインが要る(ft-login.js)。
// - サーバーの接続先がまだ空の間(ft-firebase-config.js)は、ログインなしで入力の画面だけを開く。
//   項目を画面で見て決めるためで、送信と、送った倒木報告の一覧は使えない。
// - 写真はアプリの中の写真から選ぶ(選んだ順に番号が付く)。端末の写真は変えない・消さない。
//   直すときは、倒木報告に入っている写真(端末からもう消したものも含む)が先に並ぶ。
// - 送れなかったときは、入れた内容を残したまま画面に戻る(もう一度押せる)。閉じると消える。
// 画面は 1 つのモーダルの中で切り替える(showStep): form(入力) / photos(写真を選ぶ) / list(送った倒木報告)
import { getPhotos, getPhoto, getPhotoThumbUrl } from '../photo/photos.js';
import { blurActiveElement } from '../common/ui.js';
import { showToast } from '../common/messages.js';
import { escapeHtml } from '../common/utils.js';
import { FT_REPORT_MAX_PHOTOS, circledNumber, todayInputDate } from './ft-report-data.js';
import { createFtModal, openBusy, reportCardsHtml } from './ft-ui.js';
import { createPhotoPicker } from './ft-photo-picker.js';
import { requireLogin } from './ft-login.js';
import {
  isServerReady, newReportId, saveReport, deleteReport, listMyReports, loadReportPhotos, listUsers, serverErrorText
} from './ft-server.js';

// 開いている間の状態(閉じたら null)
let state = null;

export async function openTreeReport() {
  if (state) return;
  // 接続先がまだ空なら、だれでもない人として開く(送信はできない)
  const session = isServerReady() ? await requireLogin() : { email: '', name: '' };
  if (!session || state) return;
  state = { session, draft: null, sent: [], picker: null, busy: false, el: null };
  buildDom();
  setDraft(newDraft());
  showStep('form');
  if (isServerReady()) fillReporterCandidates();
}

function closeTreeReport() {
  if (!state || state.busy) return;
  blurActiveElement();
  state.picker?.close();
  releaseDraft();
  state.el.modal.remove();
  state = null;
}

// ===== 書いている倒木報告(新しいものか、直しているもの) =====
//   id           … 倒木報告の id。送り直しても同じものを使う(二重に送らないため)
//   editing      … 直している倒木報告(サーバーから読んだもの)。新しいものは null
//   selected     … 選んだ写真の id(選んだ順)
//   uploaded     … 画像を送り終えた写真の id(→ ft-server.js の saveReport)
//   serverPhotos … 直している倒木報告の写真(id → 写真)
//   urls         … そのうち、この端末に無い写真の画像の URL(id → URL)
function newDraft() {
  return { id: newReportId(), editing: null, selected: [], uploaded: new Set(), serverPhotos: new Map(), urls: new Map() };
}

function releaseDraft() {
  for (const url of state.draft?.urls.values() ?? []) URL.revokeObjectURL(url);
}

// 書く倒木報告を入れ替えて、入力の画面に出す
function setDraft(draft) {
  releaseDraft();
  state.draft = draft;
  const { el, session } = state;
  const { editing } = draft;
  el.reporter.value = editing ? editing.reporterName : session.name;
  el.date.value = editing ? editing.reportDate : todayInputDate();
  el.place.value = editing ? editing.place : '';
  el.body.value = editing ? editing.body : '';
  el.heading.textContent = editing ? '倒木報告（修正）' : '倒木報告';
  el.note.textContent = editing
    ? '「保存」を押すと、サーバーの倒木報告が書き換わります。'
    : isServerReady()
      ? '送信すると、写真と撮影地点を含めてサーバーに保存され、登録された利用者が見られるようになります。'
      : 'サーバー（Firebase）の準備がまだできていないため、送信はできません。入力の画面を確かめるためだけに使えます。閉じると、入れた内容は消えます。';
  el.send.textContent = editing ? '保存' : '送信';
  el.closeBtn.hidden = Boolean(editing);
  el.backBtn.hidden = !editing;
  el.openSent.hidden = Boolean(editing) || !isServerReady();
  el.remove.hidden = !editing;
  renderChosen();
}

function draftPhoto(id) {
  return state.draft.serverPhotos.get(id) || getPhoto(id);
}

function draftThumb(id) {
  const url = state.draft.urls.get(id);
  return url ? Promise.resolve(url) : getPhotoThumbUrl(id);
}

// ===== 画面を作る =====
function buildDom() {
  const modal = createFtModal({
    id: 'ftTreeModal',
    title: '倒木報告',
    onClose: closeTreeReport,
    bodyHtml: `
      <div class="modal-body" data-step="form">
        <p class="modal-subtitle" data-ft-note></p>
        <div class="ft-form">
          <div class="ft-field">
            <label for="ftTreeReporter">報告者</label>
            <input type="text" id="ftTreeReporter" maxlength="100" autocomplete="off" list="ftTreeReporterList" />
            <datalist id="ftTreeReporterList"></datalist>
          </div>
          <div class="ft-field">
            <label for="ftTreeDate">報告日</label>
            <input type="date" id="ftTreeDate" />
          </div>
          <div class="ft-field">
            <label for="ftTreePlace">場所</label>
            <input type="text" id="ftTreePlace" maxlength="200" autocomplete="off" />
          </div>
          <div class="ft-field">
            <span class="ft-field-title">写真</span>
            <div class="ft-tree-photos" data-ft-chosen></div>
            <button type="button" class="btn btn-secondary" data-ft-pick>写真を選ぶ</button>
          </div>
          <div class="ft-field">
            <label for="ftTreeBody">報告内容</label>
            <textarea id="ftTreeBody" rows="5" maxlength="5000"></textarea>
          </div>
        </div>
        <div class="button-group button-group-row">
          <button type="button" class="btn btn-primary" data-ft-send></button>
          <button type="button" class="btn btn-neutral" data-ft-close data-ft-close-new>閉じる</button>
          <button type="button" class="btn btn-neutral" data-ft-back>戻る</button>
        </div>
        <div class="button-group ft-items-reset">
          <button type="button" class="btn btn-secondary" data-ft-open-sent>送った倒木報告を修正・削除</button>
          <button type="button" class="btn btn-danger" data-ft-remove>この倒木報告を削除</button>
        </div>
      </div>
      <div class="modal-body" data-step="photos" hidden>
        <p class="modal-subtitle">倒木報告に入れる写真を、番号を付けたい順に押してください（${FT_REPORT_MAX_PHOTOS} 枚まで）。もう一度押すと外れます。</p>
        <div class="photo-list-grid" data-ft-grid></div>
        <p class="ft-found-count" data-ft-count></p>
        <div class="button-group">
          <button type="button" class="btn btn-primary" data-ft-picked>決定</button>
        </div>
      </div>
      <div class="modal-body" data-step="list" hidden>
        <p class="modal-subtitle">修正・削除する倒木報告を押してください。自分（${escapeHtml(state.session.email)}）が送ったものだけが出ます。</p>
        <div class="ft-start-list" data-ft-sent></div>
        <div class="button-group">
          <button type="button" class="btn btn-neutral" data-ft-list-back>新しい倒木報告に戻る</button>
        </div>
      </div>`
  });
  const q = (sel) => modal.querySelector(sel);
  state.el = {
    modal,
    heading: q('#ftTreeModalTitle'),
    note: q('[data-ft-note]'),
    reporter: q('#ftTreeReporter'),
    reporterList: q('#ftTreeReporterList'),
    date: q('#ftTreeDate'),
    place: q('#ftTreePlace'),
    body: q('#ftTreeBody'),
    chosen: q('[data-ft-chosen]'),
    send: q('[data-ft-send]'),
    closeBtn: q('[data-ft-close-new]'),
    backBtn: q('[data-ft-back]'),
    openSent: q('[data-ft-open-sent]'),
    remove: q('[data-ft-remove]'),
    grid: q('[data-ft-grid]'),
    count: q('[data-ft-count]'),
    sent: q('[data-ft-sent]')
  };
  q('[data-ft-pick]').addEventListener('click', openPhotoStep);
  q('[data-ft-picked]').addEventListener('click', () => {
    renderChosen();
    showStep('form');
  });
  state.el.send.addEventListener('click', send);
  state.el.openSent.addEventListener('click', openSentList);
  state.el.backBtn.addEventListener('click', openSentList);
  state.el.remove.addEventListener('click', removeReport);
  q('[data-ft-list-back]').addEventListener('click', () => {
    if (state.draft.editing) setDraft(newDraft());   // 直すのをやめたときは、新しいものを書く
    showStep('form');
  });
  state.el.sent.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-ft-reload')) openSentList();
    else if (t.dataset.ftReport) startEdit(t.dataset.ftReport);
  });
}

function showStep(step) {
  blurActiveElement();
  for (const body of state.el.modal.querySelectorAll('[data-step]')) {
    body.hidden = body.dataset.step !== step;
    if (!body.hidden) body.scrollTop = 0;
  }
}

// 報告者の候補に、登録された利用者の名前を出す(読めなければ候補を出さないだけ)
async function fillReporterCandidates() {
  const { el } = state;
  try {
    for (const name of new Set((await listUsers()).map((u) => u.name).filter(Boolean))) {
      const opt = document.createElement('option');
      opt.value = name;
      el.reporterList.append(opt);
    }
  } catch (err) {
    console.warn('[ft] 利用者の名前を読めませんでした:', err);
  }
}

// 処理している間、操作を受け付けない表示を出して task を行う。失敗したら「what（理由）」と知らせて false を返す
async function runBusy(text, what, task) {
  blurActiveElement();
  state.busy = true;
  const busy = openBusy(text);
  try {
    await task(busy);
    return true;
  } catch (err) {
    console.error(`[ft] ${what}:`, err);
    showToast(`${what}（${serverErrorText(err)}）`, { durationSec: 6 });
    return false;
  } finally {
    busy.close();
    state.busy = false;
  }
}

// ===== 写真 =====
function openPhotoStep() {
  const { el, draft } = state;
  // 倒木報告に入っている写真を先に、その後にこの端末の写真を並べる(同じ写真は 1 回だけ)
  const photos = [...draft.serverPhotos.values(), ...getPhotos().filter((p) => !draft.serverPhotos.has(p.id))];
  if (photos.length === 0) {
    showToast('写真がありません。地図画面の「写真を撮影」で倒木の写真を撮ってください。', { durationSec: 5 });
    return;
  }
  showStep('photos');
  state.picker?.close();
  state.picker = createPhotoPicker({
    grid: el.grid, scroller: el.grid.closest('.modal-body'), count: el.count,
    photos, getThumb: draftThumb, selected: draft.selected, onChange: () => {}
  });
}

// 選んだ写真(縮小画像と番号)
function renderChosen() {
  const { el, draft } = state;
  el.chosen.textContent = '';
  draft.selected.forEach((id, i) => {
    const item = document.createElement('span');
    item.className = 'ft-tree-photo';
    const img = document.createElement('img');
    img.alt = `写真${circledNumber(i + 1)}`;
    draftThumb(id).then((url) => { if (url) img.src = url; });
    const badge = document.createElement('span');
    badge.className = 'ft-found-badge';
    badge.textContent = circledNumber(i + 1);
    item.append(img, badge);
    el.chosen.append(item);
  });
}

// ===== 送信・保存 =====
async function send() {
  if (!state || state.busy) return;
  const { el, session, draft } = state;
  const report = {
    reporterName: el.reporter.value.trim(),
    reportDate: el.date.value,
    place: el.place.value.trim(),
    body: el.body.value.trim(),
    photos: draft.selected.map(draftPhoto).filter(Boolean)
  };
  if (report.photos.length === 0 && !report.body) {
    showToast('写真か報告内容のどちらかを入れてください');
    return;
  }
  if (!isServerReady()) {
    showToast('サーバー（Firebase）の準備がまだできていないため、送信できません', { durationSec: 5 });
    return;
  }
  const isEdit = Boolean(draft.editing);
  const ok = await runBusy(
    isEdit ? '倒木報告を保存しています。' : '倒木報告を送っています。',
    isEdit ? '保存できませんでした。入れた内容は残っています' : '倒木報告を送れませんでした。入れた内容は残っています',
    (busy) => saveReport(draft.id, report, {
      me: session.email,
      isEdit,
      uploaded: draft.uploaded,
      onProgress: (n, total) => busy.setText(`写真を送っています（${n} / ${total}）。`)
    })
  );
  if (!ok) return;
  if (isEdit) {
    showToast('倒木報告を保存しました');
    openSentList();
  } else {
    closeTreeReport();
    showToast('倒木報告を送信しました');
  }
}

// ===== 送った倒木報告の修正・削除 =====
async function openSentList() {
  const { el, session } = state;
  showStep('list');
  el.sent.innerHTML = '<p class="ft-start-note">送った倒木報告を読み込んでいます…</p>';
  try {
    const reports = await listMyReports(session.email);
    if (state?.el !== el) return;
    state.sent = reports;
    el.sent.innerHTML = reports.length > 0
      ? reportCardsHtml(reports)
      : '<p class="ft-start-note">送った倒木報告はありません。</p>';
  } catch (err) {
    console.warn('[ft] 送った倒木報告を読み込めませんでした:', err);
    if (state?.el !== el) return;
    el.sent.innerHTML = `<p class="ft-start-note">送った倒木報告を読み込めませんでした（${escapeHtml(serverErrorText(err))}）。</p>
      <button type="button" class="btn btn-secondary" data-ft-reload>もう一度読み込む</button>`;
  }
}

async function startEdit(id) {
  if (state.busy) return;
  const { el, draft } = state;
  const report = state.sent.find((r) => r.id === id);
  if (!report) return;
  // 新しい倒木報告を書きかけていたら、消えることを確かめる
  if (!draft.editing && (draft.selected.length > 0 || el.place.value.trim() || el.body.value.trim())
    && !window.confirm('書きかけの倒木報告は消えます。\n送った倒木報告を開きますか。')) return;

  // この端末に残っている写真は、端末のものを出す。無い写真だけを、サーバーから読む
  const missing = report.photos.filter((p) => !getPhoto(p.id));
  let loaded = [];
  const ok = await runBusy('倒木報告を読み込んでいます。', '倒木報告を開けませんでした', async (busy) => {
    loaded = await loadReportPhotos({ ...report, photos: missing },
      (n) => busy.setText(`写真を読み込んでいます（${n} / ${missing.length}）。`));
  });
  if (!ok) return;
  setDraft({
    ...newDraft(),
    id: report.id,
    editing: report,
    selected: report.photos.map((p) => p.id),
    serverPhotos: new Map(report.photos.map((p) => [p.id, p])),
    urls: new Map(loaded.map((p) => [p.id, URL.createObjectURL(p.blob)]))
  });
  showStep('form');
}

async function removeReport() {
  if (state.busy) return;
  const { editing } = state.draft;
  if (!window.confirm('この倒木報告を、写真も含めてサーバーから削除しますか。\n元に戻せません。この端末の写真は消えません。')) return;
  const ok = await runBusy('倒木報告を削除しています。', '削除できませんでした', () => deleteReport(editing));
  if (!ok) return;
  showToast('倒木報告を削除しました');
  openSentList();
}
