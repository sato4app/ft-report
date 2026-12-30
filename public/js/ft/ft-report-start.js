// 報告書作成の始めの画面(仕様 docs/ft-funcspec-share.md の 3)。起動時画面の「報告書作成」から開く
// (管理者としてログインしているときだけ。2026-12-30 利用者の指示)。
// もとにするもの(サーバーの倒木報告か、この端末の写真)を選び、報告の画面(ft-report-screen.js)を開く。
// 報告の種類(発見報告・処理報告・処理未完了)は、報告の画面で選ぶ(2026-12-25 利用者の指示。それまではここで選んでいた)。
// - 倒木報告を選ぶと、その写真・報告の種類・場所・報告内容が入った状態から始まる。
// - この端末の写真から作るときは、サーバーにつながらなくてもよい。
// 「保存した報告書」のタブには、報告の画面の「保存」でサーバーに保存した報告書が並ぶ(2026-12-25)。
// 作った本人は直す・消すことができ、ほかの利用者は見る・PDF を出すことができる
// (ログインを使わない間は、だれでも直す・消すことができる。→ ft-firebase-config.js の USE_LOGIN)。
import { blurActiveElement } from '../common/ui.js';
import { showToast } from '../common/messages.js';
import { escapeHtml } from '../common/utils.js';
import { createFtModal, openBusy, reportCardsHtml, activityCardsHtml } from './ft-ui.js';
import { openReportScreen } from './ft-report-screen.js';
import { requireLogin } from './ft-login.js';
import { USE_LOGIN } from './ft-firebase-config.js';
import {
  isServerReady, serverErrorText, getSession, listReports, loadReportPhotos, REPORT_LIST_LIMIT,
  listActivityReports, loadActivityReport, ACTIVITY_LIST_LIMIT
} from './ft-server.js';

// サーバーの一覧。tree は「新しく作る」の倒木報告、saved は「保存した報告書」
const LISTS = {
  tree: { name: '倒木報告', read: listReports, limit: REPORT_LIST_LIMIT, cards: reportCardsHtml },
  saved: { name: '保存した報告書', read: listActivityReports, limit: ACTIVITY_LIST_LIMIT, cards: (reports) => activityCardsHtml(reports, state.me) }
};

// 開いている間の状態(閉じたら null)
//   me      … ログインしている人のメールアドレス
//   userName … ログインしている人の名前(報告書の記入者に入れる。まだ分からなければ空)
//   reports … 倒木報告の一覧
//   loaded  … 読み込みを始めた一覧(保存した報告書は、タブを初めて押したときに読む)
let state = null;

export function openReportStart() {
  if (state) return;
  state = { me: '', userName: '', reports: [], loaded: new Set(), el: null };
  buildDom();
  loadList('tree');
}

function closeReportStart() {
  if (!state) return;
  blurActiveElement();
  state.el.modal.remove();
  state = null;
}

function buildDom() {
  const modal = createFtModal({
    id: 'ftStartModal',
    title: '報告書作成',
    onClose: closeReportStart,
    bodyHtml: `
      <div class="modal-body">
        <div class="ft-tabs" role="tablist" aria-label="報告書作成の始め方">
          <button type="button" class="ft-tab is-active" role="tab" aria-selected="true" data-ft-tab="tree">新しく作る</button>
          <button type="button" class="ft-tab" role="tab" aria-selected="false" data-ft-tab="saved">保存した報告書</button>
        </div>
        <div data-ft-panel="tree">
          <p class="modal-subtitle">もとにする倒木報告を押すか、この端末の写真を選んでください。</p>
          <h3 class="ft-start-heading">倒木報告から作る</h3>
          <div class="ft-start-list" data-ft-list="tree"></div>
          <h3 class="ft-start-heading">この端末の写真から作る</h3>
          <div class="button-group">
            <button type="button" class="btn btn-secondary" data-ft-device>写真を選ぶ</button>
          </div>
        </div>
        <div data-ft-panel="saved" hidden>
          <p class="modal-subtitle">${USE_LOGIN
            ? '開く報告書を押してください。「自分」の印の付いたものは、修正・削除できます。ほかの人のものは、見ることと PDF の出力ができます。'
            : '開く報告書を押してください。修正・削除と、PDF の出力ができます。'}</p>
          <div class="ft-start-list" data-ft-list="saved"></div>
        </div>
      </div>`
  });
  state.el = {
    modal,
    lists: { tree: modal.querySelector('[data-ft-list="tree"]'), saved: modal.querySelector('[data-ft-list="saved"]') }
  };
  modal.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t || !state) return;
    if (t.hasAttribute('data-ft-device')) startFromDevice();
    else if (t.dataset.ftTab) showTab(t.dataset.ftTab);
    else if (t.hasAttribute('data-ft-login')) login();
    else if (t.hasAttribute('data-ft-reload')) loadList(t.closest('[data-ft-list]').dataset.ftList);
    else if (t.dataset.ftReport) startFromReport(t.dataset.ftReport);
    else if (t.dataset.ftActivity) openSaved(t.dataset.ftActivity);
  });
}

function showTab(kind) {
  const { modal } = state.el;
  for (const tab of modal.querySelectorAll('[data-ft-tab]')) {
    const on = tab.dataset.ftTab === kind;
    tab.classList.toggle('is-active', on);
    tab.setAttribute('aria-selected', String(on));
  }
  for (const panel of modal.querySelectorAll('[data-ft-panel]')) panel.hidden = panel.dataset.ftPanel !== kind;
  modal.querySelector('.modal-body').scrollTop = 0;
  if (!state.loaded.has(kind)) loadList(kind);
}

// ===== サーバーの一覧(kind: 'tree' / 'saved') =====
function showListNote(kind, text, buttonAttr = '', buttonLabel = '') {
  state.el.lists[kind].innerHTML = `<p class="ft-start-note">${escapeHtml(text)}</p>`
    + (buttonAttr ? `<button type="button" class="btn btn-secondary" ${buttonAttr}>${escapeHtml(buttonLabel)}</button>` : '');
}

async function loadList(kind) {
  const { name, read, limit, cards } = LISTS[kind];
  const { el } = state;
  state.loaded.add(kind);
  if (!isServerReady()) {
    showListNote(kind, 'サーバー（Firebase）の準備がまだできていないため、使えません。');
    return;
  }
  showListNote(kind, `${name}を読み込んでいます…`);
  try {
    const session = await getSession();
    if (state?.el !== el) return;
    if (session.status !== 'ok') {
      showListNote(kind, `${name}を使うには、ログインが要ります。`, 'data-ft-login', 'ログイン');
      return;
    }
    state.me = session.email;
    state.userName = session.name;
    const reports = await read();
    if (state?.el !== el) return;
    if (kind === 'tree') state.reports = reports;
    if (reports.length === 0) {
      showListNote(kind, `${name}はまだありません。`);
      return;
    }
    el.lists[kind].innerHTML = cards(reports)
      + (reports.length >= limit ? `<p class="ft-start-note">新しい ${limit} 件だけを出しています。</p>` : '');
  } catch (err) {
    console.warn(`[ft] ${name}を読み込めませんでした:`, err);
    if (state?.el !== el) return;
    showListNote(kind, `${name}を読み込めませんでした（${serverErrorText(err)}）。`, 'data-ft-reload', 'もう一度読み込む');
  }
}

async function login() {
  const { el } = state;
  const session = await requireLogin();
  if (session && state?.el === el) for (const kind of state.loaded) loadList(kind);
}

// ===== 報告の画面を開く =====
function startFromDevice() {
  // 写真が無くて開けなかったときは、この画面に残る(知らせは報告の画面の側で出す)
  if (openReportScreen({ userName: state.userName })) closeReportStart();
}

// 倒木報告から新しく作る
function startFromReport(id) {
  const report = state.reports.find((r) => r.id === id);
  if (!report) return;
  const { userName } = state;
  readAndOpen('tree', '写真を読み込めませんでした', async (onProgress) => (
    { treeReport: { ...report, photos: await loadReportPhotos(report, onProgress) }, userName }));
}

// 保存した報告書を開く
function openSaved(id) {
  const { me } = state;
  readAndOpen('saved', '報告書を開けませんでした', async (onProgress) => (
    { saved: await loadActivityReport(id, onProgress), me }));
}

// サーバーから読んで(read)、報告の画面を開く。読めなければ「what（理由）」と知らせて、この画面に残る
async function readAndOpen(kind, what, read) {
  const { el } = state;
  const busy = openBusy(`${LISTS[kind].name}を読み込んでいます。`);
  let source;
  try {
    source = await read((n, total) => busy.setText(`写真を読み込んでいます（${n} / ${total}）。`));
  } catch (err) {
    console.warn(`[ft] ${what}:`, err);
    showToast(`${what}（${serverErrorText(err)}）`, { durationSec: 5 });
    if (err?.code === 'ft/changed' && state?.el === el) loadList(kind);   // 一覧が古いので、読み直す
    return;
  } finally {
    busy.close();
  }
  if (state?.el !== el) return;
  if (openReportScreen(source)) closeReportStart();
}
