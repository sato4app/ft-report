// ログインの画面(仕様 docs/ft-funcspec-share.md の 5)。
// 倒木報告・利用者設定を開くときと、報告書作成で倒木報告を使うときに、requireLogin() を呼ぶ。
// ログイン済みで利用者に登録されていれば、画面を出さずにそのまま進む。
// ログインを使わない間(ft-firebase-config.js の USE_LOGIN)は、いつも画面を出さずに進む(だれか分からないので、名前などは空)。
// 画面は今の状態(getSession の status)で変わる:
//   signedOut … メールアドレスとパスワード(ログイン / 初めての方)
//   unverified … 確認のメールのリンクを押してもらう
//   notMember … 利用者に登録されていない
import { blurActiveElement } from '../common/ui.js';
import { showToast } from '../common/messages.js';
import { escapeHtml } from '../common/utils.js';
import { createFtModal, openBusy } from './ft-ui.js';
import { USE_LOGIN } from './ft-firebase-config.js';
import {
  isServerReady, serverErrorText, getSession, signIn, signUp, resendVerification, sendPasswordReset, signOutServer
} from './ft-server.js';

let connecting = false;   // 状態を調べている間(続けて押されても 1 回だけ)

// 使える状態(status が 'ok')の利用者を返す。ログインをやめた・つながらないときは null
export async function requireLogin() {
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
  if (!session || session.status === 'ok') return session;
  return openLogin(session);
}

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
        <p class="modal-subtitle">${escapeHtml(session.email)} は、利用者として登録されていません。すでに使っている人に、「利用者設定」でこのメールアドレスを登録してもらってください。</p>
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

    function bindOther() {
      body.querySelector('[data-ft-other]').addEventListener('click', () => {
        mode = 'signIn';
        email = '';
        run('ログアウトしています。', signOutServer);
      });
    }
  });
}
