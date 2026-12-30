// ft-report の画面部品(モーダルの枠・操作を受け付けない表示・倒木報告と報告書と利用者の一覧)。
// 倒木報告・報告書作成の始めの画面・利用者設定・設定・ログインで共通に使う。
// 画面はここで作って body に足す(index.html は書き換えない)。閉じるときに取り除く。
import { blurActiveElement } from '../common/ui.js';
import { showToast } from '../common/messages.js';
import { escapeHtml } from '../common/utils.js';
import { REPORT_TYPES, reportTypeLabel, formatPhotoDateTime } from './ft-report-data.js';
import { listUsers, serverErrorText } from './ft-server.js';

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

// 処理している間、操作を受け付けない表示を出して task を行う。失敗したら「what（理由）」と知らせて false を返す
export async function runBusy(text, what, task) {
  blurActiveElement();
  const busy = openBusy(text);
  try {
    await task();
    return true;
  } catch (err) {
    console.error(`[ft] ${what}:`, err);
    showToast(`${what}（${serverErrorText(err)}）`, { durationSec: 5 });
    return false;
  } finally {
    busy.close();
  }
}

// 報告者・記入者の候補(datalist)に、登録された利用者の名前を出す。同じ名前は 1 回だけ。
// サーバーから読めなければ、候補を出さないだけ
export async function fillUserNames(datalist) {
  try {
    for (const name of new Set((await listUsers()).map((u) => u.name).filter(Boolean))) {
      const opt = document.createElement('option');
      opt.value = name;
      datalist.append(opt);
    }
  } catch (err) {
    console.warn('[ft] 利用者の名前を読めませんでした:', err);
  }
}

// 利用者の一覧(所属・名前・管理者)。class が ft-user-list の要素に入れる。1 行が押せるボタンで、data-ft-user に id が入る
export function userListHtml(users) {
  return `<div class="ft-user-row ft-user-row-head" aria-hidden="true"><span>所属</span><span>名前</span><span>管理者</span></div>`
    + users.map((u) => `
    <button type="button" class="ft-user-row" data-ft-user="${escapeHtml(u.id)}">
      <span>${escapeHtml(u.affiliation)}</span>
      <span>${escapeHtml(u.name)}</span>
      <span>${u.admin ? '<span role="img" aria-label="管理者">○</span>' : ''}</span>
    </button>`).join('');
}

// 報告の種類(発見報告・処理報告・処理未完了)を選ぶラジオボタン。倒木報告と報告の画面で共通。name はラジオボタンの組の名前
export function reportTypeFieldHtml(name) {
  return `<fieldset class="ft-choice" data-ft-item="reportType">
            <legend>報告の種類</legend>
            ${REPORT_TYPES.map((t) => `<label><input type="radio" name="${name}" value="${t.key}" />${escapeHtml(t.label)}</label>`).join('')}
          </fieldset>`;
}

// 一覧に出す、報告の種類の印(選んでいなければ出さない)
function typeBadgeHtml(reportType) {
  return reportType ? `<span class="ft-report-card-type">${escapeHtml(reportTypeLabel(reportType))}</span>` : '';
}

// 倒木報告の一覧の 1 件ずつの枠(報告日・報告者・写真の枚数、報告の種類・場所、報告内容)。
// 報告の種類・場所が両方とも空なら、その行は出さない。押せるボタンで、data-ft-report に id が入る
export function reportCardsHtml(reports) {
  return reports.map((r) => `
    <button type="button" class="ft-report-card" data-ft-report="${escapeHtml(r.id)}">
      <span class="ft-report-card-head">
        <span>${escapeHtml(r.reportDate.replaceAll('-', '/') || '（報告日なし）')}　${escapeHtml(r.reporterName || '（報告者なし）')}</span>
        <span>写真 ${r.photos.length} 枚</span>
      </span>
      ${r.reportType || r.place ? `<span class="ft-report-card-place">${typeBadgeHtml(r.reportType)}${escapeHtml(r.place)}</span>` : ''}
      <span class="ft-report-card-body">${escapeHtml(r.body || '（報告内容なし）')}</span>
    </button>`).join('');
}

// 保存した報告書の一覧の 1 件ずつの枠(案件番号・対象案件・写真の枚数、報告の種類・自分の印・場所、保存した日時・記入者)。
// me: ログインしている人のメールアドレス(自分が作ったものに「自分」の印を付ける。ログインを使わないときは空で、印は出ない)。
// data-ft-activity に id が入る
export function activityCardsHtml(reports, me) {
  return reports.map((r) => `
    <button type="button" class="ft-report-card" data-ft-activity="${escapeHtml(r.id)}">
      <span class="ft-report-card-head">
        <span>${escapeHtml([r.caseId, r.subject].filter(Boolean).join('　') || '（案件番号・対象案件なし）')}</span>
        <span>写真 ${r.photos.length} 枚</span>
      </span>
      <span class="ft-report-card-place">${typeBadgeHtml(r.reportType)}${me && r.createdBy === me ? '<span class="ft-report-card-type">自分</span>' : ''}${escapeHtml(r.place)}</span>
      <span class="ft-report-card-body">${escapeHtml(formatPhotoDateTime(r.updatedMs))} 保存　${escapeHtml(r.writer ? `記入者 ${r.writer}` : '（記入者なし）')}</span>
    </button>`).join('');
}
