// 表示設定パネル(ハイキングマップ表示のメニュー ≡)
// - パネルの開閉
// - パネルのトグルで出したボタンを、パネルを閉じたときに目立たせる(noteButtonShownFromPanel)
// - パネル内のトグルの状態の保存・復元
// - 移動経路・写真の統計の表示部品と、トグルの右に添える「未出力あり/出力済み」
import { MAP_TOGGLES_KEY } from '../common/config.js';
import { t } from '../common/i18n.js';
import { readLocalJSON, writeLocalJSON } from '../common/storage.js';

const panel = document.getElementById('mapLayerPanel');

export function isLayerPanelOpen() {
  return !panel.hidden;
}

export function setLayerPanelOpen(open) {
  panel.hidden = !open;
}

// 閉じる(読み込んだもの・開いた写真などが見えるように、パネルを片付けるとき)
export function closeLayerPanel() {
  panel.hidden = true;
}

// ===== パネルのトグルで出したボタンを目立たせる =====
// 記録開始/停止ボタン・カメラボタンは ≡ の下に出るため、パネルを開いている間はパネルに隠れ、
// トグルをオンにしてもボタンが出たことが見えない。そこで、ボタンを一瞬だけ目立たせる
// (.is-attention。2 回ふくらみ、まわりに緑の輪が広がる。動きは style.css の btn-attention)のを、次の 2 回行う。
// - オンにしたとき: ボタンはパネルの下だが、ふくらみと輪はパネルの右の縁の外(画面の端との間)と
//   ≡ との間からのぞくので、パネルの裏で何かが出たことが分かる
// - パネルが閉じたとき(≡・地図のタップ・画面の切替など、閉じ方は問わない): 出たボタンそのものを見せる。
//   閉じるまでにトグルをオフに戻した・画面を離れた・カメラが使えない端末で出なかった、のときは何もしない
const attentionButtons = new Set();
const ATTENTION_CLASS = 'is-attention';

// トグルをオンにしてボタンを出したときに呼ぶ(track-ui.js / photo-ui.js から)
export function noteButtonShownFromPanel(button) {
  if (!button) return;
  playAttention(button);
  if (!panel.hidden) attentionButtons.add(button);
}

// 見えているか(hidden の要素や、隠れた画面の中の要素は矩形を持たない)
function isShown(elem) {
  return !elem.hidden && elem.getClientRects().length > 0;
}

function playAttention(button) {
  if (!isShown(button)) return;
  // 続けて呼ばれたときも最初から動かすため、いったん外して描き直させてから付け直す
  button.classList.remove(ATTENTION_CLASS);
  void button.offsetWidth;
  button.classList.add(ATTENTION_CLASS);
  const done = (e) => {
    if (e.target !== button || !e.animationName.startsWith('btn-attention')) return;
    button.classList.remove(ATTENTION_CLASS);
    button.removeEventListener('animationend', done);
  };
  button.addEventListener('animationend', done);
}

// パネルが閉じたら、覚えておいたボタンを目立たせる。閉じる処理はあちこちにあるため、
// hidden 属性の変化を見る(変化の知らせは閉じる処理を終えた後に届くので、画面の切替なども済んでいる)
if (panel) {
  new MutationObserver(() => {
    if (!panel.hidden || attentionButtons.size === 0) return;
    const buttons = [...attentionButtons];
    attentionButtons.clear();
    for (const button of buttons) playAttention(button);
  }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
}

// ===== トグルの状態の保存 =====
// 対象はパネル内のチェックボックス全部(id で対応付ける)。
// トグルを追加しても、パネル内に id 付きで置けば保存・復元の対象になる。
export function mapToggleInputs() {
  return panel ? panel.querySelectorAll('input[type="checkbox"][id]') : [];
}

// トグルの初期値の変更。トグルはまとめて保存するため、どれか1つでも切り替えた端末には、触っていない
// トグルの値も保存されている。初期値を変えてもその端末には反映されないため、変更より前の保存
// (保存値の段階 REV_FIELD が rev より小さい)にだけ、新しい初期値を1回だけ当てる。
// 当てた後にトグルを切り替えると、今の段階を付けて保存し直すため、以降は利用者の選んだ値を戻す。
// 初期値を変えるときは、rev を1つ増やした行を足す(パネルから無くしたトグルの行も消さない。
// 消すと段階の番号が下がり、次に足す行の rev を既に保存済みの段階と同じ番号にしてしまうため)。
const REV_FIELD = '_rev';
const DEFAULT_CHANGES = [
  // 2026-11-29: 「場所を検索」の初期値をオンにした。
  // 2026-11-30 にトグル自体を無くした(虫眼鏡のボタンは常に出す)。当てても対応するトグルが無いので何も起きない
  { rev: 1, id: 'toggleExplore', value: true }
];
const MAP_TOGGLES_REV = Math.max(0, ...DEFAULT_CHANGES.map((c) => c.rev));

export function saveMapToggles() {
  const states = { [REV_FIELD]: MAP_TOGGLES_REV };
  for (const input of mapToggleInputs()) states[input.id] = input.checked;
  writeLocalJSON(MAP_TOGGLES_KEY, states);
}

// 保存済みの状態を戻す。checked を書き換えるだけで change は発火させない
// (各トグルの反映は起動処理が checked を読んで行う)。保存に無いトグルは HTML の初期値のまま
export function restoreMapToggles() {
  const states = readLocalJSON(MAP_TOGGLES_KEY);
  if (!states || typeof states !== 'object') return;
  const savedRev = Number(states[REV_FIELD]) || 0;
  for (const change of DEFAULT_CHANGES) {
    if (change.rev > savedRev) states[change.id] = change.value;
  }
  for (const input of mapToggleInputs()) {
    if (typeof states[input.id] === 'boolean') input.checked = states[input.id];
  }
}

// ===== 移動経路・写真の表示部品 =====
// トグルの右に添える出力済みかどうか(「未出力あり」「出力済み」)。データが無ければ出さない
export function setToggleStatus(elem, hasData, unexported) {
  if (!elem) return;
  elem.hidden = !hasData;
  elem.classList.toggle('is-unexported', hasData && unexported);
  elem.textContent = hasData ? t(unexported ? 'common.unexported' : 'common.exported') : '';
}

// 統計表のセル(「経路 n」など、ラベル単体のもの)
export function buildStatCell(className, text) {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}

// 統計表のセル(「地点数 12」のようなラベル+値の1組)
export function buildStatPair(label, value) {
  const wrap = document.createElement('span');
  wrap.className = 'track-stat';
  wrap.appendChild(buildStatCell('track-stat-label', label));
  wrap.appendChild(buildStatCell('track-stat-value', value));
  return wrap;
}
