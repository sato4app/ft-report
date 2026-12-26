// 倒木報告の画面(仕様 docs/ft-funcspec-share.md の 2)。起動時画面の「倒木報告」から開く。
// 報告の種類・報告者・報告日・場所・写真・報告内容を入れて「保存」を押すと、サーバー(ft-server.js)に保存され、
// 登録された利用者が「報告書作成」(ft-report-start.js)で使える。
// 自分が保存した倒木報告は、「保存した報告」のタブの一覧から選んで、直す・消すことができる。
// - 使うにはログインが要る(ft-login.js)。ログインを使わない間(ft-firebase-config.js の USE_LOGIN)は、
//   だれでも使え、だれが保存したものでも直す・消すことができる。
// - サーバーの接続先がまだ空の間(ft-firebase-config.js)は、ログインなしで入力の画面だけを開く。
//   項目を画面で見て決めるためで、保存はできず、タブは出ない。
// - 入力する項目・初期値・候補は、項目設定(ft-item-settings.js)の「倒木報告」に従う。
//   報告者には、ログインしている人の名前を入れておく(直せる。2026-12-25 利用者の指示)。ログインを使わない間は空で、
//   登録された利用者の名前を候補から選ぶ。
// - 写真はアプリの中の写真から選ぶ(選んだ順に番号が付く)。端末の写真は変えない・消さない。
//   直すときは、倒木報告に入っている写真(端末からもう消したものも含む)が先に並ぶ。
// - 保存できなかったときは、入れた内容を残したまま画面に戻る(もう一度押せる)。閉じると消える。
// 画面は 1 つのモーダルの中で切り替える(showStep): form(入力) / photos(写真を選ぶ) / list(保存した倒木報告)
// form と list は、一番上のタブ「新規に報告」「保存した報告」で行き来する(報告書作成の始めの画面と同じ形)。直している間はタブを出さない
import { getPhotos, getPhoto, getPhotoThumbUrl } from '../photo/photos.js';
import { blurActiveElement } from '../common/ui.js';
import { showToast } from '../common/messages.js';
import { escapeHtml } from '../common/utils.js';
import {
  FT_REPORT_MAX_PHOTOS, circledNumber, formatPhotoDateTime, todayInputDate, loadMapFeatures, nearestPointInfo
} from './ft-report-data.js';
import { createFtModal, openBusy, reportCardsHtml, reportTypeFieldHtml, fillUserNames } from './ft-ui.js';
import { createPhotoPicker } from './ft-photo-picker.js';
import { requireLogin } from './ft-login.js';
import { loadItemSettings } from './ft-report-items.js';
import { USE_LOGIN } from './ft-firebase-config.js';
import {
  isServerReady, newReportId, saveReport, deleteReport, listReports, listMyReports, loadReportPhotos, serverErrorText,
  REPORT_LIST_LIMIT
} from './ft-server.js';

// 開いている間の状態(閉じたら null)
let state = null;

export async function openTreeReport() {
  if (state) return;
  // 接続先がまだ空なら、だれでもない人として開く(保存はできない)
  const session = isServerReady() ? await requireLogin() : { email: '', name: '' };
  if (!session || state) return;
  state = {
    session, settings: loadItemSettings('tree'), draft: null, sent: [], picker: null, busy: false, el: null,
    featuresPromise: loadMapFeatures()   // 地図データ(緊急ポイント)。写真の一覧に出す
  };
  buildDom();
  setDraft(newDraft());
  showStep('form');
  if (isServerReady()) fillUserNames(state.el.reporterList);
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
//   id           … 倒木報告の id。新しいものは、最初に「保存」を押したときに決める(id に保存の日時が入るため)。
//                  やり直しても同じものを使う(二重に保存しないため)
//   editing      … 直している倒木報告(サーバーから読んだもの)。新しいものは null
//   selected     … 選んだ写真の id(選んだ順)
//   uploaded     … 画像を送り終えた写真の id(→ ft-server.js の saveReport)
//   serverPhotos … 直している倒木報告の写真(id → 写真)
//   urls         … そのうち、この端末に無い写真の画像の URL(id → URL)
//   initial      … 画面に出したときの場所・報告内容(書きかけかどうかを見るため。→ setDraft)
function newDraft() {
  return { id: null, editing: null, selected: [], uploaded: new Set(), serverPhotos: new Map(), urls: new Map(), initial: null };
}

function releaseDraft() {
  for (const url of state.draft?.urls.values() ?? []) URL.revokeObjectURL(url);
}

// 項目を入力するかどうか(項目設定)
function isEnabled(key) {
  return state.settings[key].enabled;
}

// 選んでいる報告の種類(選んでいなければ空)
function selectedType() {
  return state.el.types.find((radio) => radio.checked)?.value ?? '';
}

// 書く倒木報告を入れ替えて、入力の画面に出す
function setDraft(draft) {
  releaseDraft();
  state.draft = draft;
  const { el, session, settings } = state;
  const { editing } = draft;
  // 新しいものには項目設定の初期値を入れる(入力しない項目は空)
  const start = (key, value) => (isEnabled(key) ? value : '');
  const type = editing ? editing.reportType : start('reportType', settings.reportType.default);
  for (const radio of el.types) radio.checked = radio.value === type;
  el.reporter.value = editing ? editing.reporterName : start('reporter', session.name);
  el.date.value = editing ? editing.reportDate : start('date', todayInputDate());
  el.place.value = editing ? editing.place : start('place', settings.place.default);
  el.body.value = editing ? editing.body : start('body', settings.body.default);
  draft.initial = { place: el.place.value, body: el.body.value };
  // 入力しない項目の欄は隠す。ただし、直す倒木報告に中身があれば出す(見えないまま残さないため)
  const filled = {
    reportType: selectedType(), reporter: el.reporter.value, date: el.date.value, place: el.place.value,
    photos: draft.selected.length > 0, body: el.body.value
  };
  for (const field of el.modal.querySelectorAll('[data-ft-item]')) {
    const key = field.dataset.ftItem;
    field.hidden = !isEnabled(key) && !filled[key];
  }
  // 横に並べた欄(報告者・報告日)が両方とも隠れたら、行ごと隠す
  for (const row of el.modal.querySelectorAll('.ft-field-row')) {
    row.hidden = [...row.children].every((field) => field.hidden);
  }
  el.heading.textContent = editing ? '倒木報告（修正）' : '倒木報告';
  el.note.textContent = editing
    ? '「保存」を押すと、サーバーの倒木報告が書き換わります。'
    : isServerReady()
      ? `「保存」を押すと、写真と撮影地点を含めてサーバーに保存され、${USE_LOGIN ? '登録された利用者が' : 'このアプリを開いた人なら、だれでも'}見られるようになります。`
      : 'サーバー（Firebase）の準備がまだできていないため、保存はできません。入力の画面を確かめるためだけに使えます。閉じると、入れた内容は消えます。';
  el.closeBtn.hidden = Boolean(editing);
  el.backBtn.hidden = !editing;
  el.tabs.hidden = Boolean(editing) || !isServerReady();
  el.removeBox.hidden = !editing;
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
// 一番上のタブ。入力の画面と一覧のそれぞれに、同じものを置く(active は選んだ状態にする方)
function tabsHtml(active) {
  const tabs = [['form', '新規に報告'], ['list', '保存した報告']].map(([step, label]) => {
    const on = step === active;
    return `<button type="button" class="ft-tab${on ? ' is-active' : ''}" role="tab" aria-selected="${on}" data-ft-tab="${step}">${label}</button>`;
  });
  return `<div class="ft-tabs" role="tablist" aria-label="倒木報告の画面">${tabs.join('')}</div>`;
}

function buildDom() {
  const placeOptions = state.settings.place.candidates.map((c) => `<option value="${escapeHtml(c)}"></option>`).join('');
  // 各欄の data-ft-item は項目設定の項目(ft-report-items.js の TREE_ITEMS の key)
  const modal = createFtModal({
    id: 'ftTreeModal',
    title: '倒木報告',
    onClose: closeTreeReport,
    bodyHtml: `
      <div class="modal-body" data-step="form">
        ${tabsHtml('form')}
        <p class="modal-subtitle" data-ft-note></p>
        <div class="ft-form">
          ${reportTypeFieldHtml('ftTreeType')}
          <div class="ft-field-row">
            <div class="ft-field" data-ft-item="reporter">
              <label for="ftTreeReporter">報告者</label>
              <input type="text" id="ftTreeReporter" maxlength="100" autocomplete="off" list="ftTreeReporterList" />
              <datalist id="ftTreeReporterList"></datalist>
            </div>
            <div class="ft-field" data-ft-item="date">
              <label for="ftTreeDate">報告日</label>
              <input type="date" id="ftTreeDate" />
            </div>
          </div>
          <div class="ft-field" data-ft-item="place">
            <label for="ftTreePlace">場所</label>
            <input type="text" id="ftTreePlace" maxlength="200" autocomplete="off" list="ftTreePlaceList" />
            <datalist id="ftTreePlaceList">${placeOptions}</datalist>
          </div>
          <div class="ft-field" data-ft-item="photos">
            <span class="ft-field-title">写真</span>
            <ul class="ft-tree-photo-list" data-ft-chosen-list></ul>
            <div class="ft-tree-photos" data-ft-chosen></div>
            <button type="button" class="btn btn-secondary" data-ft-pick>写真を選ぶ</button>
          </div>
          <div class="ft-field" data-ft-item="body">
            <label for="ftTreeBody">報告内容</label>
            <textarea id="ftTreeBody" rows="5" maxlength="5000"></textarea>
          </div>
        </div>
        <div class="button-group button-group-row">
          <button type="button" class="btn btn-primary" data-ft-save>保存</button>
          <button type="button" class="btn btn-neutral" data-ft-close data-ft-close-new>閉じる</button>
          <button type="button" class="btn btn-neutral" data-ft-back>戻る</button>
        </div>
        <div class="button-group ft-items-reset" data-ft-remove-box>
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
        ${tabsHtml('list')}
        <p class="modal-subtitle">修正・削除する倒木報告を押してください。${USE_LOGIN ? `自分（${escapeHtml(state.session.email)}）が保存したものだけが出ます。` : ''}</p>
        <div class="ft-start-list" data-ft-sent></div>
      </div>`
  });
  const q = (sel) => modal.querySelector(sel);
  state.el = {
    modal,
    heading: q('#ftTreeModalTitle'),
    tabs: q('[data-step="form"] .ft-tabs'),
    note: q('[data-ft-note]'),
    types: [...modal.querySelectorAll('input[name="ftTreeType"]')],
    reporter: q('#ftTreeReporter'),
    reporterList: q('#ftTreeReporterList'),
    date: q('#ftTreeDate'),
    place: q('#ftTreePlace'),
    body: q('#ftTreeBody'),
    chosenList: q('[data-ft-chosen-list]'),
    chosen: q('[data-ft-chosen]'),
    save: q('[data-ft-save]'),
    closeBtn: q('[data-ft-close-new]'),
    backBtn: q('[data-ft-back]'),
    removeBox: q('[data-ft-remove-box]'),
    grid: q('[data-ft-grid]'),
    count: q('[data-ft-count]'),
    sent: q('[data-ft-sent]')
  };
  q('[data-ft-pick]').addEventListener('click', openPhotoStep);
  q('[data-ft-picked]').addEventListener('click', () => {
    renderChosen();
    showStep('form');
  });
  state.el.save.addEventListener('click', save);
  state.el.backBtn.addEventListener('click', openSentList);
  q('[data-ft-remove]').addEventListener('click', removeReport);
  for (const tab of modal.querySelectorAll('[data-ft-tab]')) {
    tab.addEventListener('click', () => {
      if (tab.dataset.ftTab === 'list') openSentList();
      else showStep('form');
    });
  }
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

// 選んだ写真。上に「① 2026/12/25 10:00 倒木 （B-21より北西方向に約 20m）」(番号・撮影日時・写真の名前・
// 最も近い緊急ポイントからの方角と距離)の一覧、その下に縮小画像と番号を並べる
function renderChosen() {
  const { el, draft } = state;
  el.chosenList.textContent = '';
  el.chosen.textContent = '';
  draft.selected.forEach((id, i) => {
    const photo = draftPhoto(id);
    const line = document.createElement('li');
    const no = document.createElement('span');
    no.className = 'ft-tree-photo-no';
    no.textContent = circledNumber(i + 1);
    const text = document.createElement('span');
    // 撮影日時が分からない写真(ほかのアプリの KMZ から読んだものなど)は、番号と名前だけ
    text.textContent = [formatPhotoDateTime(photo?.timeMs), photo?.name].filter(Boolean).join(' ');
    line.append(no, text);
    el.chosenList.append(line);
    // 緊急ポイントは、地図データを読めてから足す(地図データをまだ端末に取得していなければ出さない)
    state.featuresPromise.then((features) => {
      if (!photo || !features?.points.length) return;
      const near = nearestPointInfo(features.points, photo);
      const span = document.createElement('span');
      span.className = 'ft-tree-photo-near';
      span.textContent = near ? `（${near.id}より${near.offset}）` : '（近くに緊急ポイントなし）';
      text.append(' ', span);
    });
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

// ===== 保存 =====
async function save() {
  if (!state || state.busy) return;
  const { el, session, draft } = state;
  const report = {
    reportType: selectedType(),
    reporterName: el.reporter.value.trim(),
    reportDate: el.date.value,
    place: el.place.value.trim(),
    body: el.body.value.trim(),
    photos: draft.selected.map(draftPhoto).filter(Boolean)
  };
  if (report.photos.length === 0 && !report.body) {
    // 入力しない項目(項目設定)は、文に入れない
    const names = [isEnabled('photos') && '写真', isEnabled('body') && '報告内容'].filter(Boolean);
    showToast(`${names.join('か')}${names.length > 1 ? 'のどちらか' : ''}を入れてください`);
    return;
  }
  if (!isServerReady()) {
    showToast('サーバー（Firebase）の準備がまだできていないため、保存できません', { durationSec: 5 });
    return;
  }
  const isEdit = Boolean(draft.editing);
  draft.id ??= newReportId();
  const ok = await runBusy(
    '倒木報告を保存しています。',
    '倒木報告を保存できませんでした。入れた内容は残っています',
    (busy) => saveReport(draft.id, report, {
      me: session.email,
      isEdit,
      uploaded: draft.uploaded,
      onProgress: (n, total) => busy.setText(`写真を送っています（${n} / ${total}）。`)
    })
  );
  if (!ok) return;
  if (isEdit) openSentList();
  else closeTreeReport();
  showToast('倒木報告を保存しました');
}

// ===== 保存した倒木報告の修正・削除 =====
async function openSentList() {
  const { el, session } = state;
  if (state.draft.editing) setDraft(newDraft());   // 直し終えた・やめたときは、「新規に報告」を新しいものに戻す
  showStep('list');
  el.sent.innerHTML = '<p class="ft-start-note">保存した倒木報告を読み込んでいます…</p>';
  try {
    const reports = await (USE_LOGIN ? listMyReports(session.email) : listReports());
    if (state?.el !== el) return;
    state.sent = reports;
    el.sent.innerHTML = reports.length > 0
      ? reportCardsHtml(reports)
      : '<p class="ft-start-note">保存した倒木報告はありません。</p>';
    if (!USE_LOGIN && reports.length >= REPORT_LIST_LIMIT) {
      el.sent.insertAdjacentHTML('beforeend', `<p class="ft-start-note">新しい ${REPORT_LIST_LIMIT} 件だけを出しています。</p>`);
    }
  } catch (err) {
    console.warn('[ft] 保存した倒木報告を読み込めませんでした:', err);
    if (state?.el !== el) return;
    el.sent.innerHTML = `<p class="ft-start-note">保存した倒木報告を読み込めませんでした（${escapeHtml(serverErrorText(err))}）。</p>
      <button type="button" class="btn btn-secondary" data-ft-reload>もう一度読み込む</button>`;
  }
}

async function startEdit(id) {
  if (state.busy) return;
  const { el, draft } = state;
  const report = state.sent.find((r) => r.id === id);
  if (!report) return;
  // 新しい倒木報告を書きかけていたら、消えることを確かめる
  if (!draft.editing && (draft.selected.length > 0 || el.place.value !== draft.initial.place || el.body.value !== draft.initial.body)
    && !window.confirm('書きかけの倒木報告は消えます。\n保存した倒木報告を開きますか。')) return;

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
