// 設定の画面(仕様 docs/ft-funcspec-share.md の 4.3)。起動時画面の「設定」から開く(2026-12-25 利用者の指示)。
// 今あるのは、利用者の所属の候補だけ。利用者設定(ft-admin-settings.js)の「所属」の入力欄に出る。
// - 候補はサーバーにあり、全員で同じものを使う(項目設定の候補は端末ごとで、別のもの)。
// - 「保存」で保存して閉じる。「キャンセル」「×」は保存せずに閉じる。
import { blurActiveElement } from '../common/ui.js';
import { showToast } from '../common/messages.js';
import { escapeHtml } from '../common/utils.js';
import { createFtModal, runBusy } from './ft-ui.js';
import { requireLogin } from './ft-login.js';
import { loadAffiliations, saveAffiliations } from './ft-server.js';

// 候補の数と、1 つの長さの上限(サーバーのルール docs/ft-firestore.rules と同じ。長さは利用者設定の所属と同じ)
const MAX_AFFILIATIONS = 50;
const MAX_LENGTH = 100;

// 開いている間の状態(閉じたら null)
let state = null;

export async function openSettings() {
  if (state) return;
  const session = await requireLogin();
  if (!session || state) return;
  let affiliations;
  const ok = await runBusy('設定を読み込んでいます。', '設定を読み込めませんでした', async () => {
    affiliations = await loadAffiliations();
  });
  if (!ok || state) return;
  const modal = createFtModal({
    id: 'ftSettingsModal',
    title: '設定',
    onClose: closeSettings,
    bodyHtml: `
      <div class="modal-body">
        <p class="modal-note ft-items-note">「利用者設定」の所属の欄で選べる候補を決めます。登録された利用者の全員で同じものを使います。候補を変えても、登録済みの利用者の所属は変わりません。</p>
        <div class="ft-form">
          <div class="ft-field">
            <label for="ftSettingsAffiliations">利用者の所属の候補（1 行に 1 つ）</label>
            <textarea id="ftSettingsAffiliations" rows="8">${escapeHtml(affiliations.join('\n'))}</textarea>
          </div>
        </div>
        <div class="button-group button-group-row">
          <button type="button" class="btn btn-primary" data-ft-save>保存</button>
          <button type="button" class="btn btn-neutral" data-ft-close>キャンセル</button>
        </div>
      </div>`
  });
  state = { session, modal, input: modal.querySelector('#ftSettingsAffiliations') };
  modal.querySelector('[data-ft-save]').addEventListener('click', save);
}

function closeSettings() {
  if (!state) return;
  blurActiveElement();
  state.modal.remove();
  state = null;
}

async function save() {
  const { session, input } = state;
  // 空の行と、同じものの 2 つ目からは除く
  const affiliations = [...new Set(input.value.split(/\r?\n/).map((a) => a.trim()).filter(Boolean))];
  const tooLong = affiliations.find((a) => a.length > MAX_LENGTH);
  if (affiliations.length > MAX_AFFILIATIONS || tooLong) {
    showToast(tooLong ? `所属は 1 つ ${MAX_LENGTH} 字までにしてください` : `候補は ${MAX_AFFILIATIONS} 個までにしてください`);
    input.focus();
    return;
  }
  const ok = await runBusy('保存しています。', '保存できませんでした', () => saveAffiliations(affiliations, session.email));
  if (!ok) return;
  closeSettings();
  showToast('設定を保存しました');
}
