// 利用者設定の画面(仕様 docs/ft-funcspec-share.md の 4)。起動時画面の「利用者設定」から開く。
// (2026-12-25 に「管理者設定」から名前を変えた。ファイル・関数・要素の id の名前は、変える前のまま)
// 段階は 2 つ(modal の中の data-step):
//   list … 登録された利用者の一覧(所属・名前・管理者)。押すと form に進む
//   form … 1 人分の所属・名前・メールアドレス・管理者を入れる・直す・消す
// 一覧はサーバーにあり、全員で同じものを使う。登録した名前は、ログイン(ft-login.js)に使い、報告者・記入者の候補に出る。
// - メールアドレスは任意(2026-12-26 利用者の指示)。ログインに使うので、ログインを使うとき(ft-firebase-config.js の
//   USE_LOGIN)は、登録したメールアドレスの人だけが、倒木報告を保存する・見ることができる(docs/ft-firestore.rules)。
// - 管理者としてログインしている人だけが、報告書作成・利用者設定・設定を使える(2026-12-30 利用者の指示。ft-main.js)。
// - 「保存」「削除」は 1 人ずつ、その場でサーバーに書く。「キャンセル」「×」は保存しない。
// - 自分は消せない・自分の「管理者」は外せない(管理者が 1 人もいなくなり、だれもこの画面を開けなくなるのを防ぐため)。
//   ログインを使うときは、自分のメールアドレスも変えられない。
import { blurActiveElement } from '../common/ui.js';
import { showToast } from '../common/messages.js';
import { escapeHtml } from '../common/utils.js';
import { createFtModal, runBusy, userListHtml } from './ft-ui.js';
import { requireLogin } from './ft-login.js';
import { USE_LOGIN } from './ft-firebase-config.js';
import {
  listUsers, saveUser, deleteUser, loadAffiliations, normalizeEmail, signOutServer, serverErrorText, setLoginUser
} from './ft-server.js';

// 開いている間の状態(閉じたら null)
let state = null;

export async function openAdminSettings() {
  if (state) return;
  const session = await requireLogin();
  if (!session || state) return;
  let users;
  let affiliations;
  const ok = await runBusy('利用者を読み込んでいます。', '利用者を読み込めませんでした', async () => {
    [users, affiliations] = await Promise.all([listUsers(), readAffiliations()]);
  });
  if (!ok || state) return;
  // editing は form で直している利用者(足すときは null)、plainId はメールアドレスの無いときの id、affiliations は所属の候補
  state = { session, users, affiliations, editing: null, plainId: '', el: null };
  buildDom();
  showList();
}

// 所属の候補(「設定」の画面で決めたもの)。読めなければ候補を出さないだけにする
async function readAffiliations() {
  try {
    return await loadAffiliations();
  } catch (err) {
    console.warn('[ft] 所属の候補を読めませんでした:', err);
    return [];
  }
}

function closeAdminSettings() {
  if (!state) return;
  blurActiveElement();
  state.el.modal.remove();
  state = null;
}

function buildDom() {
  const affiliationOptions = state.affiliations.map((a) => `<option value="${escapeHtml(a)}"></option>`).join('');
  const modal = createFtModal({
    id: 'ftAdminModal',
    title: '利用者設定',
    onClose: closeAdminSettings,
    bodyHtml: `
      <div class="modal-body" data-step="list">
        <p class="modal-note ft-items-note">${USE_LOGIN
          ? 'ここに登録した人が、自分のメールアドレスでログインして、倒木報告を保存したり見たりできます。'
          : 'ここに登録した人が、自分の名前を入れてログインできます。'}報告書作成・利用者設定・設定は、「管理者」の人だけが使えます。直す人を押してください。</p>
        <div class="ft-user-list" data-ft-users></div>
        <div class="button-group button-group-row">
          <button type="button" class="btn btn-primary" data-ft-add>利用者を追加</button>
          <button type="button" class="btn btn-neutral" data-ft-close>閉じる</button>
        </div>
        <p class="modal-note ft-admin-me" data-ft-me${USE_LOGIN ? '' : ' hidden'}></p>
        <div class="button-group ft-items-reset"${USE_LOGIN ? '' : ' hidden'}>
          <button type="button" class="btn btn-secondary" data-ft-logout>ログアウト</button>
        </div>
      </div>
      <div class="modal-body" data-step="form" hidden>
        <div class="ft-form ft-user-form">
          <div class="ft-field">
            <label for="ftUserAffiliation">所属</label>
            <input type="text" id="ftUserAffiliation" maxlength="100" autocomplete="off" list="ftUserAffiliationList" />
            <datalist id="ftUserAffiliationList">${affiliationOptions}</datalist>
          </div>
          <div class="ft-field">
            <label for="ftUserName">名前</label>
            <input type="text" id="ftUserName" maxlength="100" autocomplete="off" />
          </div>
          <div class="ft-field">
            <label for="ftUserEmail" data-ft-email-label></label>
            <input type="email" id="ftUserEmail" autocomplete="off" autocapitalize="none" />
          </div>
          <label class="ft-user-admin"><input type="checkbox" id="ftUserAdmin" /><span data-ft-admin-label></span></label>
        </div>
        <div class="button-group button-group-row">
          <button type="button" class="btn btn-primary" data-ft-save>保存</button>
          <button type="button" class="btn btn-neutral" data-ft-cancel>キャンセル</button>
        </div>
        <div class="button-group ft-items-reset">
          <button type="button" class="btn btn-danger" data-ft-remove>この利用者を削除</button>
        </div>
      </div>`
  });
  const q = (sel) => modal.querySelector(sel);
  state.el = {
    modal,
    heading: q('#ftAdminModalTitle'),
    users: q('[data-ft-users]'),
    me: q('[data-ft-me]'),
    affiliation: q('#ftUserAffiliation'),
    name: q('#ftUserName'),
    email: q('#ftUserEmail'),
    emailLabel: q('[data-ft-email-label]'),
    admin: q('#ftUserAdmin'),
    adminLabel: q('[data-ft-admin-label]'),
    remove: q('[data-ft-remove]')
  };
  state.el.users.addEventListener('click', (e) => {
    const row = e.target.closest('[data-ft-user]');
    if (row) showForm(state.users.find((u) => u.id === row.dataset.ftUser));
  });
  q('[data-ft-add]').addEventListener('click', () => {
    showForm(null);
    state.el.affiliation.focus();
  });
  q('[data-ft-logout]').addEventListener('click', logout);
  q('[data-ft-save]').addEventListener('click', save);
  q('[data-ft-cancel]').addEventListener('click', showList);
  state.el.remove.addEventListener('click', remove);
}

function showStep(step, heading) {
  blurActiveElement();
  state.el.heading.textContent = heading;
  for (const body of state.el.modal.querySelectorAll('[data-step]')) {
    body.hidden = body.dataset.step !== step;
    if (!body.hidden) body.scrollTop = 0;
  }
}

// ===== 一覧 =====
function showList() {
  const { el, session, users } = state;
  el.users.innerHTML = userListHtml(users);
  // 自分の名前は、この画面で直していることがあるので、一覧の方を使う
  const me = users.find((u) => isMe(u));
  el.me.textContent = `ログイン中: ${me?.name ?? session.name}（${session.email}）`;
  showStep('list', '利用者設定');
}

// ログインしている人か
function isMe(user) {
  return user?.id === state.session.id;
}

// ===== 1 人分の入力 =====
// user: 直す利用者(足すときは null)
function showForm(user) {
  const { el } = state;
  state.editing = user;
  // 画面を開いたときに決めておく(「保存」をやり直しても、二重に登録しないため)
  state.plainId = user && !user.email ? user.id : crypto.randomUUID();
  const me = isMe(user);
  el.affiliation.value = user?.affiliation ?? '';
  el.name.value = user?.name ?? '';
  el.email.value = user?.email ?? '';
  el.email.readOnly = USE_LOGIN && me;
  el.emailLabel.textContent = el.email.readOnly ? 'メールアドレス（自分のものは変えられません）' : 'メールアドレス（任意）';
  el.admin.checked = user?.admin ?? false;
  el.admin.disabled = me;
  el.adminLabel.textContent = me ? '管理者（自分のものは変えられません）' : '管理者';
  el.remove.hidden = !user || me;
  showStep('form', user ? '利用者設定（変更）' : '利用者設定（追加）');
}

// 画面の値を読む。間違いがあれば知らせて、その欄に移り、null を返す
function collectUser() {
  const { el, users, editing, plainId } = state;
  const email = normalizeEmail(el.email.value);
  const user = {
    id: email || plainId,
    affiliation: el.affiliation.value.trim(),
    name: el.name.value.trim(),
    email,
    admin: el.admin.checked
  };
  const stop = (input, text) => {
    showToast(text);
    input.focus();
    return null;
  };
  if (!user.name) return stop(el.name, '名前を入れてください');
  // 「/」はサーバーの保存先の名前に使えない
  if (email && !/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email)) return stop(el.email, 'メールアドレスを正しく入れてください（空でもかまいません）');
  if (users.some((u) => u !== editing && u.id === user.id)) return stop(el.email, '同じメールアドレスの利用者がいます');
  return user;
}

async function save() {
  const { session, editing } = state;
  const user = collectUser();
  if (!user) return;
  // ログインも、保存した倒木報告・報告書の持ち主も、メールアドレスで見分けている
  if (USE_LOGIN && editing?.email && editing.email !== user.email) {
    const what = user.email
      ? `メールアドレスを ${user.email} に変えますか。\n${user.name} は、新しいメールアドレスで「初めての方」からパスワードを決め直す必要があります。`
      : `メールアドレスを消しますか。\n${user.name} は、ログインできなくなります。`;
    if (!window.confirm(`${what}前のメールアドレスで保存した倒木報告と報告書は、直す・消すことができなくなります。`)) return;
  }
  const ok = await runBusy('保存しています。', '保存できませんでした', () => saveUser(user, editing?.id ?? '', session.email));
  if (!ok) return;
  if (isMe(editing)) {
    // 自分の名前・id(メールアドレスを変えると変わる)を、この端末で覚えているものにも写す
    state.session = { ...session, id: user.id, name: user.name };
    setLoginUser(user);
  }
  await reloadList('利用者を保存しました');
}

async function remove() {
  const { editing } = state;
  const effect = USE_LOGIN
    ? '削除した人は、倒木報告を保存したり見たりできなくなります。'
    : '削除した人は、ログインできなくなります。保存した倒木報告と報告書の名前は変わりません。';
  if (!window.confirm(`${editing.name || editing.email} を利用者から削除しますか。\n${effect}`)) return;
  const ok = await runBusy('削除しています。', '削除できませんでした', () => deleteUser(editing.id));
  if (ok) await reloadList('利用者を削除しました');
}

// 書いた後に、一覧を読み直して戻る。読み直せなければ、古い一覧を出さずに閉じる(書くことはできている)
async function reloadList(doneText) {
  const ok = await runBusy('利用者を読み込んでいます。', `${doneText}が、一覧を読み直せませんでした`, async () => {
    state.users = await listUsers();
  });
  if (!ok) {
    closeAdminSettings();
    return;
  }
  showList();
  showToast(doneText);
}

async function logout() {
  if (!window.confirm('ログアウトしますか。')) return;
  try {
    await signOutServer();
  } catch (err) {
    showToast(`ログアウトできませんでした（${serverErrorText(err)}）`, { durationSec: 5 });
    return;
  }
  closeAdminSettings();
  showToast('ログアウトしました');
}
