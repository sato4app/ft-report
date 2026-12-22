// 管理者設定の画面(仕様 docs/ft-funcspec-share.md の 4)。起動時画面の「管理者設定」から開く。
// 利用者の一覧(名前・メールアドレス・管理者)を足す・直す・消す。一覧はサーバーにあり、全員で同じものを使う。
// ここに登録したメールアドレスの人だけが、倒木報告を送る・見ることができる(docs/ft-firestore.rules)。
// - 管理者のフラグは、今は記録するだけ(2026-12-22 利用者の決定)。オンでもオフでも、使える機能は同じ。
// - 「保存」でまとめて保存して閉じる。「キャンセル」「×」は保存せずに閉じる。
// - 自分は消せない・自分のメールアドレスは変えられない(だれも入れなくなるのを防ぐため)。
import { blurActiveElement } from '../common/ui.js';
import { showToast } from '../common/messages.js';
import { escapeHtml } from '../common/utils.js';
import { createFtModal, openBusy } from './ft-ui.js';
import { requireLogin } from './ft-login.js';
import { listUsers, saveUsers, normalizeEmail, signOutServer, serverErrorText } from './ft-server.js';

// 開いている間の状態(閉じたら null)
let state = null;

export async function openAdminSettings() {
  if (state) return;
  const session = await requireLogin();
  if (!session || state) return;
  const busy = openBusy('利用者を読み込んでいます。');
  let users;
  try {
    users = await listUsers();
  } catch (err) {
    console.warn('[ft] 利用者を読み込めませんでした:', err);
    showToast(`利用者を読み込めませんでした（${serverErrorText(err)}）`, { durationSec: 5 });
    return;
  } finally {
    busy.close();
  }
  if (state) return;
  state = { session, saved: users, el: null };   // saved は開いたときの一覧(変わった人だけを保存するため)
  buildDom();
  for (const user of users) addRow(user);
}

function closeAdminSettings() {
  if (!state) return;
  blurActiveElement();
  state.el.modal.remove();
  state = null;
}

function buildDom() {
  const { session } = state;
  const modal = createFtModal({
    id: 'ftAdminModal',
    title: '管理者設定',
    onClose: closeAdminSettings,
    bodyHtml: `
      <div class="modal-body" data-ft-body>
        <p class="modal-note">ここに登録した人が、自分のメールアドレスでログインして、倒木報告を送ったり見たりできます。「管理者」は今は記録するだけで、オンでもオフでも使える機能は同じです。</p>
        <div class="ft-items" data-ft-users></div>
        <div class="button-group">
          <button type="button" class="btn btn-secondary" data-ft-add>利用者を追加</button>
        </div>
        <div class="button-group button-group-row">
          <button type="button" class="btn btn-primary" data-ft-save>保存</button>
          <button type="button" class="btn btn-neutral" data-ft-close>キャンセル</button>
        </div>
        <p class="modal-note ft-admin-me">ログイン中: ${escapeHtml(session.name)}（${escapeHtml(session.email)}）</p>
        <div class="button-group ft-items-reset">
          <button type="button" class="btn btn-secondary" data-ft-logout>ログアウト</button>
        </div>
      </div>`
  });
  state.el = { modal, users: modal.querySelector('[data-ft-users]') };
  modal.querySelector('[data-ft-add]').addEventListener('click', () => {
    const row = addRow({ name: '', email: '', admin: false });
    row.querySelector('[data-role="name"]').focus();
  });
  modal.querySelector('[data-ft-save]').addEventListener('click', save);
  modal.querySelector('[data-ft-logout]').addEventListener('click', logout);
}

// 利用者 1 人分の枠を足す
let rowSeq = 0;
function addRow({ name, email, admin }) {
  const isMe = email !== '' && email === state.session.email;
  const id = `ftUser${rowSeq++}`;
  const row = document.createElement('div');
  row.className = 'ft-item ft-user';
  row.innerHTML = `
    <div class="ft-item-body">
      <div class="ft-field">
        <label for="${id}-name">名前</label>
        <input type="text" id="${id}-name" data-role="name" maxlength="100" autocomplete="off" value="${escapeHtml(name)}" />
      </div>
      <div class="ft-field">
        <label for="${id}-email">メールアドレス${isMe ? '（自分のものは変えられません）' : ''}</label>
        <input type="email" id="${id}-email" data-role="email" autocomplete="off" autocapitalize="none" value="${escapeHtml(email)}"${isMe ? ' readonly' : ''} />
      </div>
      <div class="ft-user-foot">
        <label class="ft-user-admin"><input type="checkbox" data-role="admin"${admin ? ' checked' : ''} />管理者</label>
        ${isMe ? '' : '<button type="button" class="btn btn-neutral ft-user-remove" data-ft-remove>削除</button>'}
      </div>
    </div>`;
  row.querySelector('[data-ft-remove]')?.addEventListener('click', () => {
    const who = row.querySelector('[data-role="name"]').value.trim() || row.querySelector('[data-role="email"]').value.trim();
    if (who && !window.confirm(`${who} を利用者から外しますか。\n「保存」を押すまでは保存されません。`)) return;
    row.remove();
  });
  state.el.users.append(row);
  return row;
}

// 画面の一覧を読む。間違いがあれば知らせて、その欄に移り、null を返す
function collectUsers() {
  const users = [];
  const seen = new Set();
  for (const row of state.el.users.querySelectorAll('.ft-user')) {
    const nameInput = row.querySelector('[data-role="name"]');
    const emailInput = row.querySelector('[data-role="email"]');
    const user = {
      name: nameInput.value.trim(),
      email: normalizeEmail(emailInput.value),
      admin: row.querySelector('[data-role="admin"]').checked
    };
    const stop = (input, text) => {
      showToast(text);
      input.focus();
      return null;
    };
    if (!user.name) return stop(nameInput, '名前を入れてください');
    // 「/」はサーバーの保存先の名前に使えない
    if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(user.email)) return stop(emailInput, 'メールアドレスを正しく入れてください');
    if (seen.has(user.email)) return stop(emailInput, '同じメールアドレスの利用者がいます');
    seen.add(user.email);
    users.push(user);
  }
  return users;
}

async function save() {
  const users = collectUsers();
  if (!users) return;
  const before = new Map(state.saved.map((u) => [u.email, u]));
  const set = users.filter((u) => {
    const old = before.get(u.email);
    return !old || old.name !== u.name || old.admin !== u.admin;
  });
  const now = new Set(users.map((u) => u.email));
  const remove = state.saved.map((u) => u.email).filter((email) => !now.has(email));
  if (set.length > 0 || remove.length > 0) {
    blurActiveElement();
    const busy = openBusy('保存しています。');
    try {
      await saveUsers({ set, remove }, state.session.email);
    } catch (err) {
      console.error('[ft] 利用者を保存できませんでした:', err);
      showToast(`保存できませんでした（${serverErrorText(err)}）`, { durationSec: 5 });
      return;
    } finally {
      busy.close();
    }
  }
  closeAdminSettings();
  showToast('管理者設定を保存しました');
}

async function logout() {
  if (!window.confirm('ログアウトしますか。\n保存していない変更は消えます。')) return;
  try {
    await signOutServer();
  } catch (err) {
    showToast(`ログアウトできませんでした（${serverErrorText(err)}）`, { durationSec: 5 });
    return;
  }
  closeAdminSettings();
  showToast('ログアウトしました');
}
