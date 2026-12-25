// ft-report の画面部品(モーダルの枠・操作を受け付けない表示・倒木報告の一覧)。
// 倒木報告・報告書作成の始めの画面・管理者設定・ログインで共通に使う。
// 画面はここで作って body に足す(index.html は書き換えない)。閉じるときに取り除く。
import { escapeHtml } from '../common/utils.js';
import { REPORT_TYPES, reportTypeLabel } from './ft-report-data.js';

// モーダルを作る。bodyHtml は見出しの下に置く中身(値を入れるときは、呼ぶ側で escapeHtml を通す)。
// 「×」と、中身の data-ft-close の付いたボタンで onClose を呼ぶ。
// 背景(画面の外側)を押しても閉じない(入力した内容をうっかり失わないため)
export function createFtModal({ id, title, bodyHtml, onClose }) {
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.id = id;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', `${id}Title`);
  modal.innerHTML = `
    <div class="modal-backdrop"></div>
    <div class="modal-panel ft-found-panel" role="document">
      <header class="modal-header">
        <h2 id="${id}Title">${escapeHtml(title)}</h2>
        <button type="button" class="btn-icon" data-ft-close aria-label="閉じる">×</button>
      </header>
      ${bodyHtml}
    </div>`;
  modal.addEventListener('click', (e) => {
    if (e.target.closest('[data-ft-close]')) onClose();
  });
  document.body.append(modal);
  return modal;
}

// 処理している間、操作を受け付けない表示を出す。setText で文を変え、close で消す
export function openBusy(text) {
  const busy = document.createElement('div');
  busy.className = 'blocking-overlay';
  busy.setAttribute('role', 'alertdialog');
  busy.setAttribute('aria-modal', 'true');
  busy.setAttribute('aria-busy', 'true');
  busy.innerHTML = `
    <div class="blocking-overlay-panel" role="document">
      <div class="blocking-spinner" aria-hidden="true"></div>
      <p class="blocking-overlay-text"></p>
    </div>`;
  const label = busy.querySelector('.blocking-overlay-text');
  label.textContent = text;
  document.body.append(busy);
  return {
    setText(t) { label.textContent = t; },
    close() { busy.remove(); }
  };
}

// 報告の種類(発見報告・処理報告)を選ぶラジオボタン。倒木報告と報告の画面で共通。name はラジオボタンの組の名前
export function reportTypeFieldHtml(name) {
  return `<fieldset class="ft-choice" data-ft-item="reportType">
            <legend>報告の種類</legend>
            ${REPORT_TYPES.map((t) => `<label><input type="radio" name="${name}" value="${t.key}" />${escapeHtml(t.label)}</label>`).join('')}
          </fieldset>`;
}

// 倒木報告の一覧の 1 件ずつの枠(報告日・報告者・写真の枚数、報告の種類・場所、報告内容)。
// 報告の種類・場所が両方とも空なら、その行は出さない。押せるボタンで、data-ft-report に id が入る
export function reportCardsHtml(reports) {
  const typeHtml = (r) => (r.reportType ? `<span class="ft-report-card-type">${escapeHtml(reportTypeLabel(r.reportType))}</span>` : '');
  return reports.map((r) => `
    <button type="button" class="ft-report-card" data-ft-report="${escapeHtml(r.id)}">
      <span class="ft-report-card-head">
        <span>${escapeHtml(r.reportDate.replaceAll('-', '/') || '（報告日なし）')}　${escapeHtml(r.reporterName || '（報告者なし）')}</span>
        <span>写真 ${r.photos.length} 枚</span>
      </span>
      ${r.reportType || r.place ? `<span class="ft-report-card-place">${typeHtml(r)}${escapeHtml(r.place)}</span>` : ''}
      <span class="ft-report-card-body">${escapeHtml(r.body || '（報告内容なし）')}</span>
    </button>`).join('');
}
