// ログインの画面(仕様 docs/ft-funcspec-share.md の 5)。
// - 起動時画面の「ログイン」(ログインした後は「ログイン済」)から、openLoginScreen() で開く(2026-12-30 利用者の指示)。
//   ログインした後に開くと、別の利用者に変えることができる。
// - 倒木報告・設定を開くときと、報告書作成で倒木報告を使うときに、requireLogin() を呼ぶ。
//   ログイン済みで利用者に登録されていれば、画面を出さずにそのまま進む。
// メールアドレスでのログインを使わない間(ft-firebase-config.js の USE_LOGIN)は、利用者設定に登録された名前を入れるだけで
// ログインする(openNameLogin。本人かどうかは確かめない)。requireLogin() は、ログインしていなくても画面を出さずに進む。
// メールアドレスでのログインの画面は、今の状態(getSession の status)で変わる:
//   signedOut … メールアドレスとパスワード(ログイン / 初めての方)
//   unverified … 確認のメールのリンクを押してもらう
//   notMember … 利用者に登録されていない
//   ok … ログインしている(起動時画面から開いたときだけ)
import { blurActiveElement } from '../common/ui.js';
import { showToast } from '../common/messages.js';
import { escapeHtml } from '../common/utils.js';
import { createFtModal, openBusy, runBusy, userListHtml } from './ft-ui.js';
import { USE_LOGIN } from './ft-firebase-config.js';
import {
  isServerReady, serverErrorText, getSession, signIn, signUp, resendVerification, sendPasswordReset, signOutServer,
  getLoginUser, setLoginUser, findUsersByName
} from './ft-server.js';

let connecting = false;   // 状態を調べている間(続けて押されても 1 回だけ)

// 使える状態(status が 'ok')の利用者を返す。ログインをやめた・つながらないときは null
export async function requireLogin() {
  const session = await checkSession();
  if (!session || session.status === 'ok') return session;
  return openLogin(session);
}

// 起動時画面の「ログイン」「ログイン済」から開く
export async function openLoginScreen() {
  const session = await checkSession();
  if (!session) return;
  if (USE_LOGIN) openLogin(session);
  else openNameLogin();
}

// 今のログインの状態を調べる。サーバーを使えないときは、知らせて null を返す
async function checkSession() {
  if (connecting) return null;
  if (!isServerReady()) {
    showToast('サーバー（Firebase）の準備がまだできていないため、使えません', { durationSec: 5 });
    return null;
  }
  if (!USE_LOGIN) return getSession();
  connecting = true;
  const busy = openBusy('サーバーにつないでいます。');
  let session = null;
  try {
    session = await getSession();
  } catch (err) {
    console.warn('[ft] サーバーにつながりませんでした:', err);
    showToast(`サーバーにつながりませんでした（${serverErrorText(err)}）`, { durationSec: 5 });
  } finally {
    busy.close();
    connecting = false;
  }
  return session;
}

// ===== 名前でのログイン =====
// ログインしているときに、名前を空のまま、または登録の無い名前で押すと、ログインしていない状態に戻す(2026-12-30 利用者の指示)。
// 空のときは閉じ、登録の無い名前のときは、入れ直せるように画面に残る。
// 圏外などで登録を確かめられなかったときは、今の人のまま
function openNameLogin() {
  const modal = createFtModal({
    id: 'ftLoginModal',
    title: 'ログイン',
    onClose: close,
    bodyHtml: `
      <div class="modal-body">
        <p class="modal-subtitle" data-ft-login-note></p>
        <form class="ft-form" data-ft-login-form>
          <div class="ft-field">
            <label for="ftLoginName">名前</label>
            <input type="text" id="ftLoginName" maxlength="100" autocomplete="off" autocapitalize="none" />
          </div>
          <button type="submit" class="btn btn-primary"></button>
        </form>
        <div data-ft-same hidden>
          <p class="modal-note ft-items-note">同じ名前の利用者がいます。自分の行を押してください。</p>
          <div class="ft-user-list" data-ft-users></div>
        </div>
        <div class="button-group">
          <button type="button" class="btn btn-neutral" data-ft-close>閉じる</button>
        </div>
      </div>`
  });
  const input = modal.querySelector('#ftLoginName');
  const same = modal.querySelector('[data-ft-same]');
  let found = [];
  renderUser();
  if (!getLoginUser()) input.focus();

  // 今ログインしている人に合わせて、説明とボタンの名前を変える
  function renderUser() {
    const user = getLoginUser();
    modal.querySelector('[data-ft-login-note]').textContent = user
      ? `${user.name}${user.admin ? '（管理者）' : ''} でログインしています。別の利用者に変えるときは、その人の名前を入れてください。空のままか、登録の無い名前で押すと、ログアウトします。`
      : '利用者設定に登録された名前を入れてください。';
    modal.querySelector('[type="submit"]').textContent = user ? '利用者を変更' : 'ログイン';
  }

  function close() {
    blurActiveElement();
    modal.remove();
  }

  function loginAs(next) {
    setLoginUser(next);
    close();
    showToast(`${next.name} でログインしました`);
  }

  modal.querySelector('[data-ft-login-form]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    const before = getLoginUser();
    same.hidden = true;
    if (!name && before) {
      setLoginUser(null);
      close();
      showToast('ログアウトしました');
      return;
    }
    if (!name) {
      showToast('名前を入れてください');
      input.focus();
      return;
    }
    const ok = await runBusy('利用者を確かめています。', 'ログインできませんでした', async () => {
      found = await findUsersByName(name);
    });
    if (!ok || !modal.isConnected) return;
    if (found.length === 1) {
      loginAs(found[0]);
    } else if (found.length === 0) {
      setLoginUser(null);
      renderUser();
      showToast(before
        ? `${name} は、利用者として登録されていないため、ログアウトしました`
        : `${name} は、利用者として登録されていません`, { durationSec: 5 });
    } else {
      same.querySelector('[data-ft-users]').innerHTML = userListHtml(found);
      same.hidden = false;
    }
  });
  same.addEventListener('click', (e) => {
    const row = e.target.closest('[data-ft-user]');
    if (row) loginAs(found.find((u) => u.id === row.dataset.ftUser));
  });
}

// ===== メールアドレスでのログイン =====
function openLogin(firstSession) {
  return new Promise((resolve) => {
    let session = firstSession;
    let mode = 'signIn';   // 'signIn'(ログイン) / 'signUp'(初めての方)
    let email = '';        // 画面を切り替えても、入れたメールアドレスを残す

    const modal = createFtModal({
      id: 'ftLoginModal',
      title: 'ログイン',
      bodyHtml: '<div class="modal-body" data-ft-login></div>',
      onClose: () => finish(null)
    });
    const body = modal.querySelector('[data-ft-login]');
    render();

    function finish(result) {
      blurActiveElement();
      modal.remove();
      resolve(result);
    }

    function render() {
      if (session.status === 'unverified') renderUnverified();
      else if (session.status === 'notMember') renderNotMember();
      else if (session.status === 'ok') renderLoggedIn();
      else renderForm();
    }

    // 操作を 1 つ行い、終わったら今の状態を調べ直して画面を出し直す(使える状態になったら閉じる)
    async function run(text, action) {
      blurActiveElement();
      const busy = openBusy(text);
      try {
        await action();
        session = await getSession();
      } catch (err) {
        showToast(serverErrorText(err), { durationSec: 5 });
        return;
      } finally {
        busy.close();
      }
      if (session.status === 'ok') finish(session);
      else render();
    }

    function renderForm() {
      const signUpMode = mode === 'signUp';
      body.innerHTML = `
        <p class="modal-subtitle">${signUpMode
          ? '利用者設定に登録されたメールアドレスを入れ、このアプリで使うパスワードを決めてください。確かめるためのメールが届きます。'
          : '利用者設定に登録されたメールアドレスでログインしてください。初めて使うときは、先に「初めての方」でパスワードを決めてください。'}</p>
        <form class="ft-form" data-ft-login-form>
          <div class="ft-field">
            <label for="ftLoginEmail">メールアドレス</label>
            <input type="email" id="ftLoginEmail" autocomplete="username" autocapitalize="none" required value="${escapeHtml(email)}" />
          </div>
          <div class="ft-field">
            <label for="ftLoginPassword">パスワード${signUpMode ? '（6 文字以上）' : ''}</label>
            <input type="password" id="ftLoginPassword" autocomplete="${signUpMode ? 'new-password' : 'current-password'}" required minlength="6" />
          </div>
          <button type="submit" class="btn btn-primary">${signUpMode ? 'パスワードを決める' : 'ログイン'}</button>
        </form>
        <div class="button-group">
          <button type="button" class="btn btn-secondary" data-ft-mode>${signUpMode ? 'ログインに戻る' : '初めての方'}</button>
          ${signUpMode ? '' : '<button type="button" class="btn btn-secondary" data-ft-forgot>パスワードを忘れたとき</button>'}
        </div>`;
      const emailInput = body.querySelector('#ftLoginEmail');
      const passwordInput = body.querySelector('#ftLoginPassword');
      body.querySelector('[data-ft-login-form]').addEventListener('submit', (e) => {
        e.preventDefault();
        email = emailInput.value;
        const password = passwordInput.value;
        if (signUpMode) run('登録しています。', () => signUp(email, password));
        else run('ログインしています。', () => signIn(email, password));
      });
      body.querySelector('[data-ft-mode]').addEventListener('click', () => {
        email = emailInput.value;
        mode = signUpMode ? 'signIn' : 'signUp';
        render();
      });
      body.querySelector('[data-ft-forgot]')?.addEventListener('click', () => {
        email = emailInput.value;
        if (!email.trim()) {
          showToast('先にメールアドレスを入れてください');
          return;
        }
        run('メールを送っています。', async () => {
          await sendPasswordReset(email);
          showToast('パスワードを決め直すメールを送りました（登録されているときだけ届きます）', { durationSec: 6 });
        });
      });
    }

    function renderUnverified() {
      body.innerHTML = `
        <p class="modal-subtitle">${escapeHtml(session.email)} に確認のメールを送りました。メールの中のリンクを押してから、この画面に戻って「確認した」を押してください。届かないときは、迷惑メールのフォルダも見てください。</p>
        <div class="button-group">
          <button type="button" class="btn btn-primary" data-ft-check>確認した</button>
          <button type="button" class="btn btn-secondary" data-ft-resend>確認のメールをもう一度送る</button>
          <button type="button" class="btn btn-secondary" data-ft-other>別のメールアドレスを使う</button>
        </div>`;
      body.querySelector('[data-ft-check]').addEventListener('click', async () => {
        await run('確かめています。', async () => {});
        if (modal.isConnected && session.status === 'unverified') showToast('まだ確認できていません。メールの中のリンクを押してください', { durationSec: 5 });
      });
      body.querySelector('[data-ft-resend]').addEventListener('click', () => run('メールを送っています。', async () => {
        await resendVerification();
        showToast('確認のメールを送りました');
      }));
      bindOther();
    }

    function renderNotMember() {
      body.innerHTML = `
        <p class="modal-subtitle">${escapeHtml(session.email)} は、利用者として登録されていません。すでに使っている人に、「設定」の「利用者設定」でこのメールアドレスを登録してもらってください。</p>
        <div class="button-group">
          <button type="button" class="btn btn-primary" data-ft-check>もう一度確かめる</button>
          <button type="button" class="btn btn-secondary" data-ft-other>別のメールアドレスを使う</button>
        </div>`;
      body.querySelector('[data-ft-check]').addEventListener('click', async () => {
        await run('確かめています。', async () => {});
        if (modal.isConnected && session.status === 'notMember') showToast('まだ登録されていません');
      });
      bindOther();
    }

    function renderLoggedIn() {
      body.innerHTML = `
        <p class="modal-subtitle">${escapeHtml(session.name)}（${escapeHtml(session.email)}）でログインしています。</p>
        <div class="button-group">
          <button type="button" class="btn btn-secondary" data-ft-other>別の利用者に変える</button>
          <button type="button" class="btn btn-neutral" data-ft-close>閉じる</button>
        </div>`;
      bindOther();
    }

    function bindOther() {
      body.querySelector('[data-ft-other]').addEventListener('click', () => {
        mode = 'signIn';
        email = '';
        run('ログアウトしています。', signOutServer);
      });
    }
  });
}
