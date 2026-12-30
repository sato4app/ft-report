// サーバー(Firebase)の接続先。用意のしかたは docs/ft-firebase-setup.md。
// Firebase コンソールの「プロジェクトの設定」→「マイアプリ」に出る firebaseConfig の値を写す。
// - ここに書く値は秘密ではない(アプリを開いた人全員に届く)。データを守るのは、ログインと Firestore のルール
//   (docs/ft-firestore.rules)。ログインを使わない間(下の USE_LOGIN)は、守るものが無い。
//   サービスアカウントの鍵(秘密鍵の JSON)は、絶対にここへ書かない。
// - 空のままなら、だれもログインできないので、使えるのは倒木報告(入力の画面が開くだけで、保存できない)と
//   項目設定の倒木報告の分だけになる。
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyD1BTSGocV_rZS-3ei2CDwJBGXe0obxYOg',
  authDomain: 'ft-report.firebaseapp.com',
  projectId: 'ft-report',
  appId: '1:124054628814:web:abb94428566e001ef4e39f'
};

// メールアドレスとパスワードでのログインを使うか。利用者の表示などを先に確かめるため、使わないことにしている(2026-12-26 利用者の指示)。
// - false の間は、利用者設定に登録された名前を入れるだけでログインする(2026-12-30 利用者の指示。ft-login.js)。
//   本人かどうかは確かめず、サーバーのデータは、だれでも見る・足す・直す・消すことができる。
// - 変えるときは、docs/ft-firestore.rules の useLogin() も同じ値にして、ルールを公開し直す
//   (アプリだけ変えると、サーバーに断られるか、だれでも読み書きできるままになる)。
export const USE_LOGIN = false;
