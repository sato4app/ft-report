// サーバー(Firebase)の接続先。用意のしかたは docs/ft-firebase-setup.md。
// Firebase コンソールの「プロジェクトの設定」→「マイアプリ」に出る firebaseConfig の値を写す。
// - ここに書く値は秘密ではない(アプリを開いた人全員に届く)。データを守るのは、ログインと Firestore のルール
//   (docs/ft-firestore.rules)。サービスアカウントの鍵(秘密鍵の JSON)は、絶対にここへ書かない。
// - 空のままなら、倒木報告は入力の画面が開くだけで送信できず、管理者設定は「準備がまだ」と知らせるだけになる
//   (報告書作成は、端末の写真からなら使える)。
export const FIREBASE_CONFIG = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  appId: ''
};
