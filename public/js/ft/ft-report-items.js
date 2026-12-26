// 倒木報告・報告書作成の記入項目と、その設定(項目設定。仕様 docs/ft-funcspec-items.md)。
// 項目の一覧を持ち、倒木報告用・報告書作成用の 2 つに分けて、項目ごとに次の設定を読み書きする
// (2026-12-25 利用者の指示。それまでは発見報告用・処理報告用の 2 つだった。報告書作成用は、どの報告の種類でも共通):
//   enabled    … 入力する・しない(しない項目は入力の画面に出さず、空のままにする)
//   default    … 初期値(入力の画面を開いたときに最初から入る値)
//   candidates … 候補(入力欄で選べる値の一覧)
// 設定は端末の localStorage にだけ保存する(サーバーには送らない)。
import { readLocalJSON, writeLocalJSON } from '../common/storage.js';
import { FT_REPORT_TITLE_LINES, REPORT_TYPES } from './ft-report-data.js';
import { USE_LOGIN } from './ft-firebase-config.js';

const SETTINGS_KEY = 'ft-report.itemSettings';
// 以前の版で発見報告が覚えていた「前回の値」(記入者・通報先・通報手段)。
// 項目設定がまだ無い端末では、報告書作成の初期値としてこの値を引き継ぐ(記入者は、初期値をやめたので引き継がない)
const LEGACY_LAST_INPUTS_KEY = 'ft-report.found.lastInputs';

// 記入項目(項目設定・入力の画面に並べる順)。kind で決められる設定が変わる:
//   fixed    … 固定値(タイトル)。値だけを決める。入力の画面には出さず、決めた値をそのまま報告書に使う。
//              「入力する・しない」は選べない。lineLabels があれば、その行数に分けて決める(値は行を改行でつないだもの)
//   text     … 1 行の文字。入力する・しない、初期値、候補
//   number   … 数字。入力する・しない、初期値
//   textarea … 複数行の文字。入力する・しない、初期値
//   choice   … ラジオボタンで選ぶもの(options の [値, 名前] から)。入力する・しない、初期値
//   auto     … アプリが値を作るか、写真を選ぶもの(日時・通報日時・写真の見出し・報告日・写真)。入力する・しないだけ
// 項目ごとの指定:
//   noDefault    … 初期値を決めない
//   noCandidates … 候補を決めない
//   maxLength    … 長さの上限(初期値と、報告書作成の入力欄。サーバーのルール docs/ft-firestore.rules と同じ。
//                  タイトルは 1 行ごと、写真の見出しは 1 枚ごと)
// defaultValue は初めの状態の初期値(固定値では、その値。無ければ空)。
// 固定値も、設定の default に入れる(タイトルを初期値として決めていた版の設定も読めるように。→ normalize)。

// 報告の種類(発見報告・処理報告・処理未完了)。倒木報告と報告書作成の両方で選ぶ(2026-12-25 利用者の指示)
const REPORT_TYPE_ITEM = {
  key: 'reportType', label: '報告の種類', kind: 'choice',
  options: REPORT_TYPES.map((t) => [t.key, t.label]), defaultValue: REPORT_TYPES[0].key
};
const CONTACT_OPTIONS = [['', '未選択'], ['要', '要'], ['不要', '不要']];

// 報告者・記入者の説明(ログインを使わない間は、名前を入れられないので、候補から選ぶ)
const NO_LOGIN_NAME_NOTE = '入力の画面で、登録された利用者の名前を候補から選ぶか、直接入力します。';

// 倒木報告の項目(2026-12-24 利用者の決定の 5 つと、報告の種類。画面は ft-tree-report.js)
const TREE_ITEMS = [
  REPORT_TYPE_ITEM,
  // 報告者と、報告書作成の記入者には、ログインしている人の名前を入れる。初期値は決めない(2026-12-25 利用者の指示)
  { key: 'reporter', label: '報告者', kind: 'text', noDefault: true, noCandidates: true, maxLength: 100,
    note: USE_LOGIN
      ? 'ログインしている人の名前が入ります（入力の画面で直せます）。候補には、登録された利用者の名前が出ます。'
      : NO_LOGIN_NAME_NOTE },
  { key: 'date', label: '報告日', kind: 'auto', note: '今日の日付が入ります。' },
  { key: 'place', label: '場所', kind: 'text', maxLength: 200 },
  { key: 'photos', label: '写真', kind: 'auto', note: 'アプリの中の写真から選びます。写真と報告内容のどちらかは「入力する」にしてください。' },
  { key: 'body', label: '報告内容', kind: 'textarea', maxLength: 5000 }
];

// 報告書作成の項目(画面は ft-report-screen.js)
export const REPORT_ITEMS = [
  // 報告書のタイトル。
  // 2026-11-27 に初期値・候補を決める項目として足し、2026-11-29 に固定値にして、1 行目と 2 行目に分けた(利用者の指示)。
  // 報告書の見出しには 1 行目と 2 行目を横に並べて出し、ファイル名には 1 行目だけを使う。
  // (同じ日に足したサブタイトルの項目は、2 行目に置き換えてやめた)
  { key: 'title', label: 'タイトル', kind: 'fixed', lineLabels: ['1 行目', '2 行目'], maxLength: 100,
    defaultValue: FT_REPORT_TITLE_LINES.join('\n'),
    note: '入力の画面には出しません。報告書の見出しには 1 行目と 2 行目を横に並べて出し、ファイル名には 1 行目だけを使います。' },
  REPORT_TYPE_ITEM,
  // 案件番号・対象案件はタイトルの下に置く。初期値・候補は決めない。必須にはしない(項目設定・入力の画面とも)。
  // ほかの項目と同じく「入力する・しない」を選べる(どれも 2026-11-29 利用者の指示)。
  // 案件番号は報告書の見出しの左(以前の版の番号の枠)に出し、ファイル名にも使う。
  // 案件番号の key(caseId)は、最初に「案件ID」の名前で足したときのまま
  { key: 'caseId', label: '案件番号', kind: 'text', noDefault: true, noCandidates: true, maxLength: 100,
    note: '初期値・候補はありません（報告ごとに入力の画面で入力します）。' },
  { key: 'subject', label: '対象案件', kind: 'text', noDefault: true, noCandidates: true, maxLength: 200,
    note: '初期値・候補はありません（報告ごとに入力の画面で入力します）。' },
  { key: 'date', label: '日時', kind: 'auto', maxLength: 100, note: '写真の撮影日時から作ります。' },
  { key: 'weather', label: '天気', kind: 'text', maxLength: 50, candidates: ['晴', '曇', '雨', '雪'] },
  { key: 'temperature', label: '気温（℃）', kind: 'number' },
  { key: 'writer', label: '記入者', kind: 'text', noDefault: true, noCandidates: true, maxLength: 100,   // 候補も決めない(2026-11-29 利用者の指示)
    note: USE_LOGIN
      ? 'ログインしている人の名前が入ります（入力の画面で直せます）。ログインしていないときは空です。'
      : NO_LOGIN_NAME_NOTE },
  { key: 'place', label: '場所', kind: 'text', maxLength: 200 },
  { key: 'reportTo', label: '通報先', kind: 'text', maxLength: 200 },
  { key: 'reportMeans', label: '通報手段', kind: 'text', maxLength: 100, candidates: ['メール', '電話', 'LINE'] },
  { key: 'reportDate', label: '通報日時', kind: 'auto', note: '今日の日付が入ります。' },
  { key: 'participants', label: '参加者', kind: 'text', maxLength: 500 },
  { key: 'body', label: '活動内容', kind: 'textarea', maxLength: 5000 },
  { key: 'captions', label: '写真の見出し', kind: 'auto', maxLength: 200, note: '写真の名前が入ります（「写真3」など最初の名前のままなら空）。' },
  { key: 'contactReportTo', label: '通報先へ連絡', kind: 'choice', options: CONTACT_OPTIONS },
  { key: 'contactGov', label: '行政への連絡', kind: 'choice', options: CONTACT_OPTIONS },
  { key: 'notes', label: '連絡事項', kind: 'textarea', maxLength: 5000 }
];

// 項目設定の組(項目設定の画面のタブ)
export const SETTING_GROUPS = [
  { key: 'tree', label: '倒木報告', items: TREE_ITEMS },
  { key: 'report', label: '報告書作成', items: REPORT_ITEMS }
];

export function groupItems(group) {
  return SETTING_GROUPS.find((g) => g.key === group).items;
}

export function hasDefault(item) {
  return item.kind !== 'auto' && !item.noDefault;
}

export function hasCandidates(item) {
  return item.kind === 'text' && !item.noCandidates;
}

// 「入力する・しない」を選べるか(固定値は選べない。常に報告書に出す)
export function hasToggle(item) {
  return item.kind !== 'fixed';
}

// 初めの状態の設定(全部の項目を入力する。初期値・候補は項目の定義のもの。無ければ空)
// group: 'tree'(倒木報告) / 'report'(報告書作成)
export function defaultItemSettings(group) {
  const settings = {};
  for (const item of groupItems(group)) {
    settings[item.key] = { enabled: true, default: item.defaultValue || '', candidates: [...(item.candidates || [])] };
  }
  return settings;
}

// 保存してある値を、今の項目の一覧に合わせて整える(項目が増えても減っても読めるように)
function normalize(group, saved) {
  const settings = defaultItemSettings(group);
  if (!saved || typeof saved !== 'object') return settings;
  for (const item of groupItems(group)) {
    const s = saved[item.key];
    if (!s || typeof s !== 'object') continue;
    const target = settings[item.key];
    if (typeof s.enabled === 'boolean' && hasToggle(item)) target.enabled = s.enabled;
    // 選ぶ項目で、選べない値が入っていたら、初めの値のままにする
    if (hasDefault(item) && typeof s.default === 'string'
      && (item.kind !== 'choice' || item.options.some(([value]) => value === s.default))) {
      target.default = s.default;
    }
    if (hasCandidates(item) && Array.isArray(s.candidates)) {
      target.candidates = s.candidates.map((c) => String(c).trim()).filter(Boolean);
    }
  }
  // タイトルを 1 行目・2 行目に分ける前(app-shell-2026-11-29.8 まで)の設定は、タイトルが 1 行(改行が無い)。
  // 初めのタイトル(1 行目と 2 行目をつないだもの)のままなら、新しい初めの値(2 行に分けたもの)にする。
  // 書き換えていたら 1 行目にし、サブタイトル(2 行目に置き換えてやめた項目)を決めていれば 2 行目にする
  const oldTitle = saved.title?.default;
  if (settings.title && typeof oldTitle === 'string' && !oldTitle.includes('\n')) {
    const oldSubtitle = typeof saved.subtitle?.default === 'string' ? saved.subtitle.default : '';
    settings.title.default = oldTitle === FT_REPORT_TITLE_LINES.join('')
      ? FT_REPORT_TITLE_LINES.join('\n')
      : `${oldTitle}\n${oldSubtitle}`;
  }
  return settings;
}

// 設定を読む(保存が無ければ初めの状態)
export function loadItemSettings(group) {
  const saved = readLocalJSON(SETTINGS_KEY);
  const all = saved && typeof saved === 'object' ? saved : {};
  if (all[group]) return normalize(group, all[group]);
  const settings = defaultItemSettings(group);
  if (group !== 'report') return settings;
  // 発見報告用・処理報告用に分けていた版(app-shell-2026-12-24.2 まで)の設定は、発見報告用のものを引き継ぐ
  if (all.found) return normalize(group, all.found);
  // 項目設定を作る前の版で覚えていた前回の値を、初期値として引き継ぐ
  const last = readLocalJSON(LEGACY_LAST_INPUTS_KEY);
  for (const key of ['reportTo', 'reportMeans']) {
    if (typeof last?.[key] === 'string' && last[key].trim()) settings[key].default = last[key].trim();
  }
  return settings;
}

// 設定を保存する(発見報告用・処理報告用の古い設定は、消さずに残す)
export function saveItemSettings(group, settings) {
  const all = readLocalJSON(SETTINGS_KEY);
  const next = all && typeof all === 'object' ? all : {};
  next[group] = normalize(group, settings);
  writeLocalJSON(SETTINGS_KEY, next);
}
