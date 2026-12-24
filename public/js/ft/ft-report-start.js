// 報告書作成の始めの画面(仕様 docs/ft-funcspec-share.md の 3)。起動時画面の「報告書作成」から開く。
// 報告の種類(発見報告・処理報告)と、もとにするもの(サーバーの倒木報告か、この端末の写真)を選び、
// 報告の画面(ft-report-screen.js)を開く。
// - 倒木報告を選ぶと、その写真・報告者・場所・報告内容が入った状態から始まる。
// - この端末の写真から作るときは、ログインもサーバーも要らない。
import { blurActiveElement } from '../common/ui.js';
import { showToast } from '../common/messages.js';
import { escapeHtml } from '../common/utils.js';
import { REPORT_TYPES } from './ft-report-items.js';
import { createFtModal, openBusy, reportCardsHtml } from './ft-ui.js';
import { openReportScreen } from './ft-report-screen.js';
import { requireLogin } from './ft-login.js';
import {
  isServerReady, serverErrorText, getSession, listReports, loadReportPhotos, REPORT_LIST_LIMIT
} from './ft-server.js';

// 開いている間の状態(閉じたら null)
let state = null;

export function openReportStart() {
  if (state) return;
  state = { type: REPORT_TYPES[0].key, reports: [], el: null };
  buildDom();
  selectType(state.type);
  loadList();
}

function closeReportStart() {
  if (!state) return;
  blurActiveElement();
  state.el.modal.remove();
  state = null;
}

function buildDom() {
  const tabs = REPORT_TYPES.map((t) =>
    `<button type="button" class="ft-tab" role="tab" data-ft-type="${t.key}">${escapeHtml(t.label)}</button>`).join('');
  const modal = createFtModal({
    id: 'ftStartModal',
    title: '報告書作成',
    onClose: closeReportStart,
    bodyHtml: `
      <div class="modal-body">
        <p class="modal-subtitle">報告の種類を選び、もとにする倒木報告を押してください。</p>
        <div class="ft-tabs" role="tablist" aria-label="報告の種類">${tabs}</div>
        <h3 class="ft-start-heading">倒木報告から作る</h3>
        <div class="ft-start-list" data-ft-list></div>
        <h3 class="ft-start-heading">この端末の写真から作る</h3>
        <div class="button-group">
          <button type="button" class="btn btn-secondary" data-ft-device>写真を選ぶ</button>
        </div>
      </div>`
  });
  state.el = { modal, list: modal.querySelector('[data-ft-list]') };
  modal.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t || !state) return;
    if (t.dataset.ftType) selectType(t.dataset.ftType);
    else if (t.hasAttribute('data-ft-device')) startFromDevice();
    else if (t.hasAttribute('data-ft-login')) login();
    else if (t.hasAttribute('data-ft-reload')) loadList();
    else if (t.dataset.ftReport) startFromReport(t.dataset.ftReport);
  });
}

function selectType(type) {
  state.type = type;
  for (const tab of state.el.modal.querySelectorAll('.ft-tab')) {
    const on = tab.dataset.ftType === type;
    tab.classList.toggle('is-active', on);
    tab.setAttribute('aria-selected', String(on));
  }
}

// ===== 倒木報告の一覧 =====
function showListNote(text, buttonAttr = '', buttonLabel = '') {
  state.el.list.innerHTML = `<p class="ft-start-note">${escapeHtml(text)}</p>`
    + (buttonAttr ? `<button type="button" class="btn btn-secondary" ${buttonAttr}>${escapeHtml(buttonLabel)}</button>` : '');
}

async function loadList() {
  if (!isServerReady()) {
    showListNote('サーバー（Firebase）の準備がまだできていないため、使えません。');
    return;
  }
  showListNote('倒木報告を読み込んでいます…');
  const { el } = state;
  try {
    const session = await getSession();
    if (state?.el !== el) return;
    if (session.status !== 'ok') {
      showListNote('倒木報告を使うには、ログインが要ります。', 'data-ft-login', 'ログイン');
      return;
    }
    const reports = await listReports();
    if (state?.el !== el) return;
    state.reports = reports;
    renderList();
  } catch (err) {
    console.warn('[ft] 倒木報告を読み込めませんでした:', err);
    if (state?.el !== el) return;
    showListNote(`倒木報告を読み込めませんでした（${serverErrorText(err)}）。`, 'data-ft-reload', 'もう一度読み込む');
  }
}

async function login() {
  const { el } = state;
  const session = await requireLogin();
  if (session && state?.el === el) loadList();
}

function renderList() {
  const { el, reports } = state;
  if (reports.length === 0) {
    showListNote('倒木報告はまだありません。');
    return;
  }
  el.list.innerHTML = reportCardsHtml(reports)
    + (reports.length >= REPORT_LIST_LIMIT
      ? `<p class="ft-start-note">新しい ${REPORT_LIST_LIMIT} 件だけを出しています。</p>` : '');
}

// ===== 報告の画面を開く =====
function startFromDevice() {
  // 写真が無くて開けなかったときは、この画面に残る(知らせは報告の画面の側で出す)
  if (openReportScreen(state.type)) closeReportStart();
}

async function startFromReport(id) {
  const { el, type } = state;
  const report = state.reports.find((r) => r.id === id);
  if (!report) return;
  const total = report.photos.length;
  const busy = openBusy('倒木報告を読み込んでいます。');
  let photos;
  try {
    photos = await loadReportPhotos(report, (n) => busy.setText(`写真を読み込んでいます（${n} / ${total}）。`));
  } catch (err) {
    console.warn('[ft] 倒木報告の写真を読み込めませんでした:', err);
    showToast(`写真を読み込めませんでした（${serverErrorText(err)}）`, { durationSec: 5 });
    if (err?.code === 'ft/changed' && state?.el === el) loadList();   // 一覧が古いので、読み直す
    return;
  } finally {
    busy.close();
  }
  if (state?.el !== el) return;
  if (openReportScreen(type, { ...report, photos })) closeReportStart();
}
