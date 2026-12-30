// 項目設定の画面(仕様 docs/ft-funcspec-items.md)。起動時画面の「項目設定」から開く。
// 倒木報告・報告書作成の記入項目ごとに、入力する・しない、初期値、候補を決める。
// 報告書作成のタイトルは固定値で、1 行目と 2 行目の値だけを決める(入力の画面には出さない)。
// 案件番号・対象案件は、入力する・しないだけを決める(初期値・候補は無い)。
// - 倒木報告と報告書作成はタブで切り替える。切り替えても、保存するまでの変更は両方とも残る。
// - ログインしていなければ、倒木報告の設定だけを出し、タブは出さない(2026-12-30 利用者の指示)。報告書作成の設定は変えない。
// - 「保存」で、出している設定(両方か、倒木報告だけ)を保存して閉じる。「キャンセル」「×」は保存せずに閉じる。
// - 画面(モーダル)はここで作る(index.html は書き換えない)。開くたびに作り、閉じたら取り除く。
// - 背景(画面の外側)を押しても閉じない(変更をうっかり失わないため)。
import { blurActiveElement } from '../common/ui.js';
import { showToast } from '../common/messages.js';
import { escapeHtml } from '../common/utils.js';
import {
  SETTING_GROUPS, groupItems, hasDefault, hasCandidates, hasToggle,
  loadItemSettings, saveItemSettings, defaultItemSettings
} from './ft-report-items.js';
import { splitTitleLines } from './ft-report-data.js';
import { getLoginUser } from './ft-server.js';

// 開いている間の状態(閉じたら null)
let state = null;

export function openItemSettings() {
  if (state) return;
  // groups は、この画面に出す設定の組
  const groups = getLoginUser() ? SETTING_GROUPS : SETTING_GROUPS.filter((g) => g.key === 'tree');
  const drafts = {};
  for (const g of groups) drafts[g.key] = loadItemSettings(g.key);
  state = { groups, drafts, current: groups[0].key, el: null };
  buildDom();
  renderItems();
}

function closeItemSettings() {
  if (!state) return;
  blurActiveElement();
  state.el.modal.remove();
  state = null;
}

function buildDom() {
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.id = 'ftItemsModal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'ftItemsTitle');
  const { groups } = state;
  const only = groups.length === 1 ? groups[0].label : '';   // 1 組だけのときは、その名前を見出しに出す
  const tabs = groups.map((g) =>
    `<button type="button" class="ft-tab" role="tab" data-ft-group="${g.key}">${escapeHtml(g.label)}</button>`).join('');
  modal.innerHTML = `
    <div class="modal-backdrop"></div>
    <div class="modal-panel ft-found-panel" role="document">
      <header class="modal-header">
        <h2 id="ftItemsTitle">項目設定${only && `（${escapeHtml(only)}）`}</h2>
        <button type="button" class="btn-icon" data-ft-cancel aria-label="閉じる">×</button>
      </header>
      <div class="modal-body" data-ft-body>
        <div class="ft-tabs" role="tablist" aria-label="設定する画面"${only && ' hidden'}>${tabs}</div>
        <p class="modal-note ft-items-note">${escapeHtml(groups.map((g) => g.label).join('と'))}の入力の画面に出す項目、最初から入る値（初期値）、入力欄で選べる候補を決めます。「入力する」を外した項目は入力の画面に出さず、空のままになります。設定はこの端末（このブラウザ）の中にだけ保存され、ほかの人やほかの端末には影響しません。</p>
        <div class="ft-items" data-ft-items></div>
        <div class="button-group button-group-row">
          <button type="button" class="btn btn-primary" data-ft-save>保存</button>
          <button type="button" class="btn btn-neutral" data-ft-cancel>キャンセル</button>
        </div>
        <div class="button-group ft-items-reset">
          <button type="button" class="btn btn-secondary" data-ft-reset>${only ? 'この' : 'このタブの'}設定を初めの状態に戻す</button>
        </div>
      </div>
    </div>`;
  document.body.append(modal);
  state.el = {
    modal,
    body: modal.querySelector('[data-ft-body]'),
    items: modal.querySelector('[data-ft-items]')
  };

  modal.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-ft-cancel')) closeItemSettings();
    else if (t.hasAttribute('data-ft-save')) save();
    else if (t.hasAttribute('data-ft-reset')) resetCurrent();
    else if (t.dataset.ftGroup) switchGroup(t.dataset.ftGroup);
  });
  // 「入力する」を外した項目は、初期値・候補の欄を閉じる(値は残す)
  modal.addEventListener('change', (e) => {
    const box = e.target.closest('input[data-role="enabled"]');
    if (box) box.closest('.ft-item').classList.toggle('is-off', !box.checked);
  });
}

// 今のタブの設定を画面に出す
function renderItems() {
  const { el, current } = state;
  const settings = state.drafts[current];
  for (const tab of el.modal.querySelectorAll('.ft-tab')) {
    const on = tab.dataset.ftGroup === current;
    tab.classList.toggle('is-active', on);
    tab.setAttribute('aria-selected', String(on));
  }
  el.items.textContent = '';
  for (const item of groupItems(current)) {
    const s = settings[item.key];
    const card = document.createElement('div');
    card.className = 'ft-item';
    card.classList.toggle('is-off', !s.enabled);
    card.dataset.key = item.key;
    const id = `ftItem-${item.key}`;
    let body = '';
    if (item.note) {
      body = `<p class="ft-item-note">${escapeHtml(item.note)}</p>`;
    }
    const max = item.maxLength ? ` maxlength="${item.maxLength}"` : '';
    if (hasDefault(item) && item.lineLabels) {
      // 行に分けて決める固定値(タイトルの 1 行目・2 行目)。値は行を改行でつないで持つ
      const lines = splitTitleLines(s.default);
      body += item.lineLabels.map((label, i) => `<div class="ft-field"><label for="${id}-line${i}">固定値（${label}）</label>`
        + `<input type="text" id="${id}-line${i}" data-role="default-line" autocomplete="off"${max} value="${escapeHtml(lines[i])}" /></div>`).join('');
    } else if (hasDefault(item)) {
      let input;
      if (item.kind === 'choice') {
        const options = item.options.map(([value, label]) =>
          `<option value="${value}"${s.default === value ? ' selected' : ''}>${label}</option>`).join('');
        input = `<select id="${id}-default" data-role="default">${options}</select>`;
      } else if (item.kind === 'textarea') {
        input = `<textarea id="${id}-default" data-role="default" rows="3"${max}>${escapeHtml(s.default)}</textarea>`;
      } else if (item.kind === 'number') {
        input = `<input type="number" step="any" id="${id}-default" data-role="default" value="${escapeHtml(s.default)}" />`;
      } else {
        input = `<input type="text" id="${id}-default" data-role="default" autocomplete="off"${max} value="${escapeHtml(s.default)}" />`;
      }
      const defaultLabel = item.kind === 'fixed' ? '固定値' : '初期値';
      body += `<div class="ft-field"><label for="${id}-default">${defaultLabel}</label>${input}</div>`;
    }
    if (hasCandidates(item)) {
      body += `<div class="ft-field"><label for="${id}-candidates">候補（1 行に 1 つ）</label>`
        + `<textarea id="${id}-candidates" data-role="candidates" rows="3">${escapeHtml(s.candidates.join('\n'))}</textarea></div>`;
    }
    // 「入力する・しない」を選べない項目(タイトル。固定値)は、チェックの代わりに「固定値」と出す
    const head = hasToggle(item)
      ? `<label class="ft-item-head">
          <input type="checkbox" data-role="enabled"${s.enabled ? ' checked' : ''} />
          <span class="ft-item-name">${escapeHtml(item.label)}</span>
          <span class="ft-item-state">入力する</span>
        </label>`
      : `<div class="ft-item-head">
          <span class="ft-item-name">${escapeHtml(item.label)}</span>
          <span class="ft-item-state">固定値</span>
        </div>`;
    card.innerHTML = `${head}<div class="ft-item-body">${body}</div>`;
    el.items.append(card);
  }
}

// 画面の値を、今のタブの下書きに写す
function collectCurrent() {
  const settings = state.drafts[state.current];
  for (const card of state.el.items.querySelectorAll('.ft-item')) {
    const s = settings[card.dataset.key];
    const box = card.querySelector('[data-role="enabled"]');
    if (box) s.enabled = box.checked;   // 選べない項目(タイトル)は常に報告書に出す
    const def = card.querySelector('[data-role="default"]');
    if (def) s.default = def.value;
    const lines = card.querySelectorAll('[data-role="default-line"]');
    if (lines.length > 0) s.default = [...lines].map((input) => input.value).join('\n');
    const cand = card.querySelector('[data-role="candidates"]');
    if (cand) s.candidates = cand.value.split(/\r?\n/).map((c) => c.trim()).filter(Boolean);
  }
}

function switchGroup(group) {
  if (group === state.current) return;
  collectCurrent();
  state.current = group;
  renderItems();
  state.el.body.scrollTop = 0;
}

function resetCurrent() {
  const { label } = state.groups.find((g) => g.key === state.current);
  if (!window.confirm(`${label}の項目の設定を、初めの状態（全部の項目を入力する。初期値と候補も初めのもの）に戻しますか。\n「保存」を押すまでは保存されません。`)) return;
  state.drafts[state.current] = defaultItemSettings(state.current);
  renderItems();
}

function save() {
  collectCurrent();
  // 倒木報告は、写真も報告内容も無いと保存できない(ft-tree-report.js の save)
  const { tree } = state.drafts;
  if (!tree.photos.enabled && !tree.body.enabled) {
    switchGroup('tree');
    showToast('倒木報告の写真と報告内容は、どちらかを「入力する」にしてください', { durationSec: 5 });
    return;
  }
  for (const g of state.groups) saveItemSettings(g.key, state.drafts[g.key]);
  closeItemSettings();
  showToast('項目の設定を保存しました');
}
