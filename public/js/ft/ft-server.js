// サーバー(Firebase)とのやり取り。仕様は docs/ft-funcspec-share.md、用意のしかたは docs/ft-firebase-setup.md。
// - 倒木報告・報告書(報告書作成で保存したもの)・利用者の一覧・設定を Firestore に置いて共有する。
//   だれが読み書きできるかは、Firestore のルール(docs/ft-firestore.rules)で決める(アプリの側では守れないため)。
// - ログインを使うとき(ft-firebase-config.js の USE_LOGIN)は、登録された利用者だけが読み書きできる。利用者は
//   Firebase Authentication のメールアドレスとパスワードでログインする(確認のメールで本人のものと確かめる)。
//   使わないときは、だれでも読み書きできる。createdBy・updatedBy(メールアドレス)は空になる。
//   その間の「ログイン」は、登録された利用者の名前を入れて、だれが使っているかを端末に覚えるだけ(サーバーは確かめない)。
// - Firebase の部品(SDK)は、使うときに初めて読み込む。使わない人の起動は遅くならず、
//   サーバーにつながらなくても、ほかの機能(地図・報告書作成など)は動く。
// データの置き場所(項目の詳しい仕様は docs/ft-firebase-dbspec.md):
//   ftUsers/{メールアドレス(小文字)か、無ければ乱数}  { name, affiliation(所属), email(空でもよい), admin, updatedAt, updatedBy }
//   ftSettings/common                 { affiliations(利用者の所属の候補): [文字], updatedAt, updatedBy }
//   ftReports/{id}                    { reportType, reporterName, reportDate, place, body, photos: [{ id, name, timeMs, lat, lng }], createdBy, createdAt, updatedAt(直したとき) }
//   ftActivityReports/{id}            { 報告書作成の項目, treeReportId, photos: [{ id, name, timeMs, lat, lng, caption }], createdBy, createdAt, updatedAt }
//   (どちらも)/photos/{写真の id}     { image(JPEG), createdBy }
// 写真を Cloud Storage でなく Firestore に置くのは、Cloud Storage が有料のプランでしか使えないため。
// Firestore の 1 件の上限(1 MiB)に収まるよう、大きい写真は縮めてから送る。
import { FIREBASE_CONFIG, USE_LOGIN } from './ft-firebase-config.js';
import { drawToJpeg, errorText } from '../common/utils.js';
import { readLocalJSON, writeLocalJSON } from '../common/storage.js';

const SDK_URL = 'https://www.gstatic.com/firebasejs/13.5.1';
const USERS = 'ftUsers';
const SETTINGS = 'ftSettings';                  // 設定。全員で共通の 1 件(common)だけ
const REPORTS = 'ftReports';                    // 倒木報告
const ACTIVITY_REPORTS = 'ftActivityReports';   // 報告書(様式の名前「山林部会活動報告」から)

// 待つ上限[ms]。電波が弱いと、成功も失敗もしないまま止まることがあるため
const TIMEOUT_MS = 20000;
const PHOTO_TIMEOUT_MS = 60000;

// 報告書作成の一覧に出す倒木報告の数(新しい順)
export const REPORT_LIST_LIMIT = 100;
// 保存した報告書の一覧に出す数。無料の枠に入る数(写真 5 枚ずつで 200 件ほど)より多くし、古いものも開けるようにする
export const ACTIVITY_LIST_LIMIT = 300;

// 送る写真 1 枚の上限(Firestore の 1 件の上限 1 MiB より小さくする)
const PHOTO_MAX_BYTES = 900 * 1024;
// 上限を超える写真の縮め方(長辺 px, JPEG の品質)。上から順に試す
const PHOTO_SHRINK_STEPS = [[1600, 0.7], [1600, 0.55], [1280, 0.6], [1024, 0.6]];

// サーバーの接続先が書いてあるか
export function isServerReady() {
  return Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId);
}

// ===== 失敗の文 =====
const ERROR_TEXTS = {
  'auth/invalid-credential': 'メールアドレスかパスワードが違います',
  'auth/wrong-password': 'メールアドレスかパスワードが違います',
  'auth/user-not-found': 'メールアドレスかパスワードが違います',
  'auth/invalid-email': 'メールアドレスの形が正しくありません',
  'auth/missing-password': 'パスワードを入れてください',
  'auth/email-already-in-use': 'このメールアドレスは、パスワードを決め終わっています。「ログイン」から入ってください',
  'auth/weak-password': 'パスワードは 6 文字以上にしてください',
  'auth/password-does-not-meet-requirements': 'パスワードをもっと長く、複雑にしてください',
  'auth/too-many-requests': '試した回数が多すぎます。しばらくしてからやり直してください',
  'auth/user-disabled': 'このメールアドレスは使えなくなっています',
  'auth/operation-not-allowed': 'サーバーのログインの設定がまだできていません',
  'auth/configuration-not-found': 'サーバーのログインの設定がまだできていません',
  'permission-denied': USE_LOGIN
    ? '許可されていない操作です。利用者として登録されているか確かめてください'
    : '許可されていない操作です。サーバーのルールが、ログインなしで使えるものになっているか確かめてください',
  'resource-exhausted': 'サーバーの無料枠の上限に達しています',
  'auth/network-request-failed': '通信できません',
  'unavailable': '通信できません',
  'unknown': '通信できません',   // Firestore は、圏外で通信できないときにこれを返す
  'ft/timeout': '通信できません'
};

// 例外を、利用者に見せる日本語の文にする
export function serverErrorText(err) {
  if (ERROR_TEXTS[err?.code]) return ERROR_TEXTS[err.code];
  if (err instanceof TypeError) return '通信できません';   // 部品を読み込めない・fetch の失敗(英語の文になる)
  return errorText(err);
}

function withTimeout(promise, ms = TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'ft/timeout' })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// ===== 接続 =====
let fbPromise = null;

// Firebase の部品を読み込んでつなぐ(1 回だけ。失敗したら次に呼んだときにやり直す)。
// 返す値: { A: 認証の部品, F: Firestore の部品, auth, db }(A・auth は、ログインを使わないときは null)
function connect() {
  if (!fbPromise) {
    fbPromise = (async () => {
      const [{ initializeApp }, F, A] = await Promise.all([
        import(`${SDK_URL}/firebase-app.js`),
        import(`${SDK_URL}/firebase-firestore-lite.js`),
        USE_LOGIN ? import(`${SDK_URL}/firebase-auth.js`) : null
      ]);
      const app = initializeApp(FIREBASE_CONFIG);
      if (!A) return { A, F, auth: null, db: F.getFirestore(app) };
      // ログインした状態は、この端末のこのブラウザに残す(ログアウトするまで)
      const auth = A.initializeAuth(app, { persistence: [A.indexedDBLocalPersistence, A.browserLocalPersistence] });
      auth.languageCode = 'ja';   // 確認のメール・パスワードを決め直すメールの言語
      return { A, F, auth, db: F.getFirestore(app) };
    })();
    fbPromise.catch(() => { fbPromise = null; });
  }
  return withTimeout(fbPromise);
}

// ===== この端末でログインしている人(2026-12-30 利用者の指示) =====
// { id(利用者の一覧の id), name, admin }。ログインしていなければ null。
// 端末に覚えておき、次に開いたときは、サーバーにつながる前からログインしている扱いにする。
// 起動時画面のボタン(ft-main.js)は、これを見て出し分ける
const LOGIN_USER_KEY = 'ft-report.loginUser';
let loginUser = readLocalJSON(LOGIN_USER_KEY);
let onLoginUserChange = () => {};

export function getLoginUser() {
  return loginUser;
}

export function setLoginUser(user) {
  loginUser = user && { id: user.id, name: user.name, admin: user.admin };
  writeLocalJSON(LOGIN_USER_KEY, loginUser);
  onLoginUserChange();
}

// ログインしている人が変わったときに呼ぶ処理を決める(1 つだけ)
export function watchLoginUser(handler) {
  onLoginUserChange = handler;
}

// 覚えている人の登録を、サーバーで確かめる(名前・管理者かどうかを今のものにし、登録が無ければログアウトする)
export async function refreshLoginUser() {
  const before = loginUser;
  if (!before) return;
  if (USE_LOGIN) {
    await getSession();
    return;
  }
  const users = await listUsers();
  if (loginUser !== before) return;   // 確かめている間に、別の人に変えた
  // メールアドレスを足す・変えると id が変わるので、id で見つからなければ名前で探す
  const sameName = users.filter((u) => u.name === before.name);
  setLoginUser(users.find((u) => u.id === before.id) ?? (sameName.length === 1 ? sameName[0] : null));
}

// 名前が同じ利用者(空白の有無、全角と半角、大文字と小文字の違いは見ない)
export async function findUsersByName(name) {
  const toKey = (text) => text.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  return (await listUsers()).filter((u) => toKey(u.name) === toKey(name));
}

// ===== ログイン =====
// 今のログインの状態を調べる。返す値:
//   { status: 'signedOut' }                   … ログインしていない
//   { status: 'unverified', email }           … 確認のメールのリンクをまだ押していない
//   { status: 'notMember', email }            … 利用者設定に登録されていない
//   { status: 'ok', id, email, name, admin }  … 使える。ログインを使わないときは、いつもこれ
//     (email は空。id・name・admin は、名前でログインした人のもので、していなければ空)
export async function getSession() {
  if (!USE_LOGIN) {
    return { status: 'ok', id: loginUser?.id ?? '', email: '', name: loginUser?.name ?? '', admin: loginUser?.admin ?? false };
  }
  const session = await readAuthSession();
  setLoginUser(session.status === 'ok' ? session : null);
  return session;
}

async function readAuthSession() {
  const { A, F, auth, db } = await connect();
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return { status: 'signedOut' };
  try {
    // ルールが見るのはトークンの中の値なので、メールの確認が済んだらトークンを取り直す
    const token = await withTimeout(A.getIdTokenResult(user));
    if (!token.claims.email_verified) {
      await withTimeout(A.reload(user));
      if (!user.emailVerified) return { status: 'unverified', email: user.email };
      await withTimeout(A.getIdToken(user, true));
    }
  } catch (err) {
    // 利用者が消された・パスワードが変わったなどで、ログインが無効になっている
    if (['auth/user-token-expired', 'auth/user-not-found', 'auth/invalid-user-token'].includes(err?.code)) {
      await A.signOut(auth);
      return { status: 'signedOut' };
    }
    throw err;
  }
  const email = normalizeEmail(user.email);
  const snap = await withTimeout(F.getDoc(F.doc(db, USERS, email)));
  if (!snap.exists()) return { status: 'notMember', email };
  const data = snap.data();
  return { status: 'ok', id: email, email, name: String(data.name ?? ''), admin: data.admin === true };
}

export async function signIn(email, password) {
  const { A, auth } = await connect();
  await withTimeout(A.signInWithEmailAndPassword(auth, normalizeEmail(email), password));
}

// 初めての人: パスワードを決め、本人のメールアドレスか確かめるメールを送る
export async function signUp(email, password) {
  const { A, auth } = await connect();
  const { user } = await withTimeout(A.createUserWithEmailAndPassword(auth, normalizeEmail(email), password));
  await withTimeout(A.sendEmailVerification(user));
}

export async function resendVerification() {
  const { A, auth } = await connect();
  if (auth.currentUser) await withTimeout(A.sendEmailVerification(auth.currentUser));
}

export async function sendPasswordReset(email) {
  const { A, auth } = await connect();
  await withTimeout(A.sendPasswordResetEmail(auth, normalizeEmail(email)));
}

export async function signOutServer() {
  const { A, auth } = await connect();
  await A.signOut(auth);
  setLoginUser(null);
}

// ===== 利用者(利用者設定) =====
export function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

// 利用者の一覧(名前の順): [{ id, email, name, affiliation, admin }]
export async function listUsers() {
  const { F, db } = await connect();
  const snap = await withTimeout(F.getDocs(F.collection(db, USERS)));
  return snap.docs
    .map((d) => {
      const data = d.data();
      // 所属は後から足した項目(2026-12-25)なので、無い利用者もいる
      return {
        id: d.id, email: d.id.includes('@') ? d.id : '', name: String(data.name ?? ''),
        affiliation: String(data.affiliation ?? ''), admin: data.admin === true
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ja') || a.id.localeCompare(b.id));
}

// 利用者を 1 人足す・書き換える。oldId は書き換える前の id(足すときは空)。
// id(保存先の名前)は、メールアドレスがあればメールアドレス(ルールが、ログインした人を登録済みか調べるのに使う)、
// 無ければ呼ぶ側で決めた、「@」の入らない文字。id が変わるときは前のものを消す(両方できるか、両方できないか)
export async function saveUser({ id, email, name, affiliation, admin }, oldId, updatedBy) {
  const { F, db } = await connect();
  const batch = F.writeBatch(db);
  if (oldId && oldId !== id) batch.delete(F.doc(db, USERS, oldId));
  batch.set(F.doc(db, USERS, id), { name, affiliation, email, admin, updatedAt: F.serverTimestamp(), updatedBy });
  await withTimeout(batch.commit());
}

export async function deleteUser(id) {
  const { F, db } = await connect();
  await withTimeout(F.deleteDoc(F.doc(db, USERS, id)));
}

// ===== 設定(全員で共通のもの。項目設定は端末ごとで、サーバーに置かない) =====
// 所属の候補の初めの値(2026-12-25 利用者の指示)。「設定」の「利用者の所属設定」で一度も保存していないときに使う
const DEFAULT_AFFILIATIONS = ['山パト', 'MVG', '倒木処理班'];

// 利用者の所属の候補: ['山パト', …]
export async function loadAffiliations() {
  const { F, db } = await connect();
  const snap = await withTimeout(F.getDoc(F.doc(db, SETTINGS, 'common')));
  const saved = snap.exists() ? snap.data().affiliations : null;
  return Array.isArray(saved) ? saved.map(String) : [...DEFAULT_AFFILIATIONS];
}

export async function saveAffiliations(affiliations, updatedBy) {
  const { F, db } = await connect();
  await withTimeout(F.setDoc(F.doc(db, SETTINGS, 'common'), { affiliations, updatedAt: F.serverTimestamp(), updatedBy }));
}

// ===== 倒木報告・報告書で共通 =====
// 新しい倒木報告・報告書の id。「今の日時(日本時間)-4 桁の乱数」の形(例: 20261225-1431-0427。2026-12-25 利用者の指示)。
// - 保存の日時が入るよう、最初に「保存」を押したときに呼ぶ。
// - 送るのに失敗してやり直すときは、同じ id を使う(二重にならないようにするため)。
// - 乱数は、同じ分に保存したものの id が重ならないようにするため。端末の時差の設定によらず、日本時間にする
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
export function newReportId() {
  const [date, time] = new Date(Date.now() + JST_OFFSET_MS).toISOString().split('T');
  const random = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
  return `${date.replaceAll('-', '')}-${time.slice(0, 5).replace(':', '')}-${random}`;
}

async function fitPhoto(blob) {
  if (blob.size <= PHOTO_MAX_BYTES) return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    for (const [edge, quality] of PHOTO_SHRINK_STEPS) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const jpeg = await drawToJpeg(bitmap,
        Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)), quality);
      if (jpeg && jpeg.size <= PHOTO_MAX_BYTES) return jpeg;
    }
  } finally {
    bitmap.close?.();
  }
  throw new Error('写真を送れる大きさに縮められませんでした');
}

// 画面で開いた後に、サーバーの倒木報告・報告書が直された・消されたとき
const NAMES = { [REPORTS]: '倒木報告', [ACTIVITY_REPORTS]: '報告書' };
function changedError(collectionName) {
  return Object.assign(new Error(`この${NAMES[collectionName]}は、ほかで直されたか消されています。開き直してください`), { code: 'ft/changed' });
}

// 本体と写真の画像を送る・直す。
// - 新しい写真を先に送り、報告の本体を最後に書く(途中で失敗しても、写真の欠けた報告が一覧に出ないようにするため)。
// - 直すときは、外した写真の画像も消す。本体の書き換えと同時に行う(片方だけになるのを防ぐため)。
// - 直す・消すことができるのは、保存した本人だけ(docs/ft-firestore.rules。ログインを使わないときは、だれでも)。
// fields:   本体に書く項目(写真の一覧 photos は、写真の見出しなども含めて、呼ぶ側で作る)
// photos:   写真(新しい写真には画像 blob が要る)
// createFields: 最初に書くときだけ足す項目
// isEdit:   もうサーバーにあるものを直すとき true
// uploaded: 画像を送り終えた写真の id(Set)。失敗してやり直すときに同じものを渡すと、続きから送る
// onProgress(n, total): 新しい写真の n 枚目を送り始めるときに呼ぶ
async function saveWithPhotos(collectionName, id, { fields, photos, createFields = () => ({}) }, { me, isEdit, uploaded, onProgress }) {
  const { F, db } = await connect();
  const ref = F.doc(db, collectionName, id);
  const snap = await withTimeout(F.getDoc(ref));
  if (isEdit && !snap.exists()) throw changedError(collectionName);
  // 新しく送るときも、前回書けたのに返事が届かなかっただけなら、もうサーバーにある。そのときは今の内容に直す
  const before = snap.exists() ? snap.data().photos.map((p) => p.id) : [];

  const newPhotos = photos.filter((p) => !before.includes(p.id) && !uploaded.has(p.id));
  // 画像の無い写真は、直している間に別の端末で外されたもの(サーバーの画像も、もう消えている)
  if (newPhotos.some((p) => !p.blob)) throw changedError(collectionName);
  for (const [i, photo] of newPhotos.entries()) {
    onProgress(i + 1, newPhotos.length);
    const jpeg = await fitPhoto(photo.blob);
    const image = F.Bytes.fromUint8Array(new Uint8Array(await jpeg.arrayBuffer()));
    await withTimeout(F.setDoc(F.doc(ref, 'photos', photo.id), { image, createdBy: me }), PHOTO_TIMEOUT_MS);
    uploaded.add(photo.id);
  }

  const now = new Set(photos.map((p) => p.id));
  const removed = [...new Set([...before, ...uploaded])].filter((photoId) => !now.has(photoId));
  await commitWithPhotoDeletes(F, db, ref, removed, (batch) => {
    if (snap.exists()) batch.update(ref, { ...fields, updatedAt: F.serverTimestamp() });
    else batch.set(ref, { ...fields, ...createFields(F), createdBy: me, createdAt: F.serverTimestamp() });
  });
}

// 本体に書く、写真 1 枚の中身
function photoFields({ id, name, timeMs, lat, lng }) {
  return { id, name: name || '', timeMs: Number.isFinite(timeMs) ? timeMs : null, lat, lng };
}

// 写真を、画像(blob)付きで読む。返す写真は photos.js の写真と同じ形({ id, name, timeMs, lat, lng, blob })に、本体の値を足したもの
async function loadPhotos(collectionName, report, onProgress) {
  const { F, db } = await connect();
  const photos = [];
  for (const [i, photo] of report.photos.entries()) {
    onProgress(i + 1, report.photos.length);
    const snap = await withTimeout(F.getDoc(F.doc(db, collectionName, report.id, 'photos', photo.id)), PHOTO_TIMEOUT_MS);
    // 一覧を開いた後に、書いた人が直したか、消した
    if (!snap.exists()) throw changedError(collectionName);
    photos.push({ ...photo, blob: new Blob([snap.data().image.toUint8Array()], { type: 'image/jpeg' }) });
  }
  return photos;
}

// ===== 倒木報告 =====
// 倒木報告を送る・直す。
// report: { reportType(ft-report-data.js の REPORT_TYPES の key か ''), reporterName, reportDate('2026-12-22'), place, body, photos(選んだ順) }
export function saveReport(id, report, options) {
  const { reportType, reporterName, reportDate, place, body, photos } = report;
  const fields = { reportType, reporterName, reportDate, place, body, photos: photos.map(photoFields) };
  return saveWithPhotos(REPORTS, id, { fields, photos }, options);
}

// 保存した倒木報告を、写真の画像ごと消す
export async function deleteReport(report) {
  const { F, db } = await connect();
  const ref = F.doc(db, REPORTS, report.id);
  await commitWithPhotoDeletes(F, db, ref, report.photos.map((p) => p.id), (batch) => batch.delete(ref));
}

// 報告の本体の書き込みと、写真の画像の削除をまとめて行う(全部できるか、全部できないか)。
// ルールがまとめて調べられる数に上限(20)があり、1 件ごとに利用者かどうかを調べるので、
// 本体と写真 19 枚までを一度に行う。それより多い分(20 枚全部を外す・消すときの 1 枚)は、先に消す
const DELETES_PER_BATCH = 19;
async function commitWithPhotoDeletes(F, db, ref, photoIds, writeMain) {
  const addDeletes = (batch, ids) => {
    for (const photoId of ids) batch.delete(F.doc(ref, 'photos', photoId));
  };
  for (let i = DELETES_PER_BATCH; i < photoIds.length; i += DELETES_PER_BATCH) {
    const first = F.writeBatch(db);
    addDeletes(first, photoIds.slice(i, i + DELETES_PER_BATCH));
    await withTimeout(first.commit());
  }
  const batch = F.writeBatch(db);
  writeMain(batch);
  addDeletes(batch, photoIds.slice(0, DELETES_PER_BATCH));
  await withTimeout(batch.commit());
}

function toReport(d) {
  const data = d.data();
  return {
    id: d.id,
    reportType: String(data.reportType ?? ''),
    reporterName: String(data.reporterName ?? ''),
    reportDate: String(data.reportDate ?? ''),
    place: String(data.place ?? ''),
    body: String(data.body ?? ''),
    photos: Array.isArray(data.photos) ? data.photos : [],
    createdMs: data.createdAt?.toMillis?.() ?? 0
  };
}

// 倒木報告の一覧(保存した順の新しいものから REPORT_LIST_LIMIT 件)。写真の画像は含まない
export async function listReports() {
  const { F, db } = await connect();
  const q = F.query(F.collection(db, REPORTS), F.orderBy('createdAt', 'desc'), F.limit(REPORT_LIST_LIMIT));
  const snap = await withTimeout(F.getDocs(q));
  return snap.docs.map(toReport);
}

// 自分が保存した倒木報告の一覧(新しい順)。
// 並べ替えはアプリの側で行う(サーバーで行うと、コンソールで索引を作ってもらう必要があるため)
export async function listMyReports(me) {
  const { F, db } = await connect();
  const snap = await withTimeout(F.getDocs(F.query(F.collection(db, REPORTS), F.where('createdBy', '==', me))));
  return snap.docs.map(toReport).sort((x, y) => y.createdMs - x.createdMs);
}

// 倒木報告の写真を、画像付きで読む
export function loadReportPhotos(report, onProgress) {
  return loadPhotos(REPORTS, report, onProgress);
}

// ===== 報告書(報告書作成で「保存」したもの。2026-12-25 利用者の指示) =====
// 見るのは登録された利用者の全員、直す・消すのは作った本人だけ(docs/ft-firestore.rules。ログインを使わないときは、どちらもだれでも)。
// 写真は、もとの倒木報告とは別に、同じ大きさのまま報告書の側にも持つ(倒木報告が直されても消されても、報告書は変わらない)。

// 文字の項目(名前は項目設定の項目の key と同じ。写真の見出しは photos の中の caption)
const ACTIVITY_TEXT_FIELDS = [
  'title', 'reportType', 'caseId', 'subject', 'date', 'weather', 'writer', 'place', 'reportTo', 'reportMeans',
  'reportDate', 'participants', 'body', 'contactReportTo', 'contactGov', 'notes',
  'treeReportId'   // もとの倒木報告の id(端末の写真から作ったときは空)
];

function activityTexts(data) {
  return Object.fromEntries(ACTIVITY_TEXT_FIELDS.map((key) => [key, String(data[key] ?? '')]));
}

function toActivityReport(d) {
  const data = d.data();
  return {
    id: d.id,
    ...activityTexts(data),
    temperature: Number.isFinite(data.temperature) ? data.temperature : null,
    photos: Array.isArray(data.photos) ? data.photos : [],
    createdBy: String(data.createdBy ?? ''),
    updatedMs: data.updatedAt?.toMillis?.() ?? 0
  };
}

// 報告書を保存する・直す。
// report: 文字の項目(ACTIVITY_TEXT_FIELDS)・temperature(数字か null)・photos(選んだ順。caption 付き)
export function saveActivityReport(id, report, options) {
  const fields = {
    ...activityTexts(report),
    temperature: report.temperature,
    photos: report.photos.map((p) => ({ ...photoFields(p), caption: p.caption || '' }))
  };
  // 保存した日時は、最初の保存でも入れる(一覧を新しい順に並べるため。項目の無いものは、一覧に出なくなる)
  const createFields = (F) => ({ updatedAt: F.serverTimestamp() });
  return saveWithPhotos(ACTIVITY_REPORTS, id, { fields, photos: report.photos, createFields }, options);
}

// 保存した報告書の一覧(保存した順の新しいものから ACTIVITY_LIST_LIMIT 件)。写真の画像は含まない
export async function listActivityReports() {
  const { F, db } = await connect();
  const q = F.query(F.collection(db, ACTIVITY_REPORTS), F.orderBy('updatedAt', 'desc'), F.limit(ACTIVITY_LIST_LIMIT));
  const snap = await withTimeout(F.getDocs(q));
  return snap.docs.map(toActivityReport);
}

// 報告書を 1 つ、写真の画像付きで読む(一覧を開いた後に直されていても、今の内容になるよう、本体から読み直す)
export async function loadActivityReport(id, onProgress) {
  const { F, db } = await connect();
  const snap = await withTimeout(F.getDoc(F.doc(db, ACTIVITY_REPORTS, id)));
  if (!snap.exists()) throw changedError(ACTIVITY_REPORTS);
  const report = toActivityReport(snap);
  return { ...report, photos: await loadPhotos(ACTIVITY_REPORTS, report, onProgress) };
}

// 報告書を、写真の画像ごと消す(もう無ければ何もしない)
export async function deleteActivityReport(id) {
  const { F, db } = await connect();
  const ref = F.doc(db, ACTIVITY_REPORTS, id);
  const snap = await withTimeout(F.getDoc(ref));
  if (!snap.exists()) return;
  await commitWithPhotoDeletes(F, db, ref, toActivityReport(snap).photos.map((p) => p.id), (batch) => batch.delete(ref));
}
