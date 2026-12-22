// マーカー設定モジュール
// 地図上の各マーカー(緊急ポイント/ルート/スポット/通行止め/使用禁止施設/現在地点/移動記録関連/写真撮影地点等)の色・形状・サイズを
// 設定UI(マーカーの設定モーダル)で編集し、localStorage に保存して地図へ反映する。

import {
  MARKER_SETTINGS_KEY, MARKER_SETTINGS_REV_KEY, MARKER_TYPES, MARKER_SHAPES, MARKER_SHAPE_SYMBOLS
} from '../common/config.js';
import { setOverlayStyle } from './map-overlays.js';
import { shapeToSVG } from './marker-icons.js';
import { setCurrentLocationStyle } from './geolocation.js';
import { setTrackStyle, setTrackStartStyle, setTrackCurrentStyle } from '../track/track.js';
import { setPhotoStyle } from '../photo/photos.js';
import { t } from '../common/i18n.js';
import { readLocalJSON, writeLocalJSON } from '../common/storage.js';

const el = {
  settingsModal: document.getElementById('settingsModal'),
  markerSettingsList: document.getElementById('markerSettingsList'),
  markerSettingsNotes: document.getElementById('markerSettingsNotes'),
  btnResetMarkerSettings: document.getElementById('btnResetMarkerSettings')
};

// 種別(config.js の MARKER_TYPES の key) → 地図へスタイルを反映する関数
const overlayStyleSetter = (key) => (style) => setOverlayStyle(key, style);
const STYLE_SETTERS = {
  emergency: overlayStyleSetter('emergency'),
  hikingRoute: overlayStyleSetter('hikingRoute'),
  spot: overlayStyleSetter('spot'),
  closureClosed: overlayStyleSetter('closureClosed'),
  closureDifficult: overlayStyleSetter('closureDifficult'),
  facilityProhibited: overlayStyleSetter('facilityProhibited'),
  currentLocation: setCurrentLocationStyle,
  trackStart: setTrackStartStyle,
  trackCurrent: setTrackCurrentStyle,
  track: setTrackStyle,
  photo: setPhotoStyle
};

// ===== 既定値の変更に合わせた保存値の置き換え(各段階1回だけ) =====
// マーカー設定は全種別をまとめて保存するため、一度でも設定を変えた端末には、変えていない種別の
// 既定値もそのまま残る。既定値を変えてもその端末には反映されないため、旧既定のままの値だけを置き換える。
// 行った段階を MARKER_SETTINGS_REV_KEY に残し、以降は利用者が同じ値を選んでもそのままにする。
// 通行困難地点の既定サイズの経緯: 16px(〜2026.57) → 20px(2026.58〜) → 24px(2026.63) → 20px(2026.64〜)
//   段階1(2026.63): 旧既定の 20px・16px を 24px に置き換えた。
//   段階2(2026.64): 既定を 20px に戻した。段階1を済ませた端末は、段階1で入れた 24px を 20px に戻す。
//   段階1を済ませていない端末は、既定と同じ 20px も利用者が選んだ 24px も触らず、16px だけを 20px にする。
//   どちらも利用者が選んだ他のサイズは変えない。
// 使用禁止施設の既定サイズの経緯: 14px(2026.134〜2026.137) → 20px(2026.138〜)
//   段階3(2026.138): 旧既定の 14px を 20px に置き換える。利用者が選んだ他のサイズは変えない。
//   施設は 2026.134 で加えた種別で、既定は 14px の1つしかなかったため、どの段階の端末でも 14px だけを置き換える。
const MARKER_SETTINGS_REV = 3;
// 既定サイズ(20px)へ置き換える保存値。キーはこの端末で済んでいる段階(段階2を済ませた端末は対象なし)
const CLOSURE_DIFFICULT_OLD_DEFAULT_SIZES = { 0: [16], 1: [24] };
// 使用禁止施設の旧既定サイズ(段階3で既定サイズへ置き換える保存値)
const FACILITY_PROHIBITED_OLD_DEFAULT_SIZE = 14;

// 種別の既定サイズ(config.js の MARKER_TYPES)
function defaultSize(key) {
  return MARKER_TYPES.find((m) => m.key === key).size;
}

function migrateMarkerSettings() {
  try {
    const rev = Number(localStorage.getItem(MARKER_SETTINGS_REV_KEY)) || 0;
    if (rev >= MARKER_SETTINGS_REV) return;
    const raw = localStorage.getItem(MARKER_SETTINGS_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    let changed = false;
    // 段階1・2: 通行困難地点
    const difficult = saved && saved.closureDifficult;
    const oldSizes = CLOSURE_DIFFICULT_OLD_DEFAULT_SIZES[rev] || [];
    if (difficult && oldSizes.includes(difficult.size)) {
      difficult.size = defaultSize('closureDifficult');
      changed = true;
    }
    // 段階3: 使用禁止施設(ここに来るのは段階3を済ませていない端末だけ)
    const facility = saved && saved.facilityProhibited;
    if (facility && facility.size === FACILITY_PROHIBITED_OLD_DEFAULT_SIZE) {
      facility.size = defaultSize('facilityProhibited');
      changed = true;
    }
    if (changed) localStorage.setItem(MARKER_SETTINGS_KEY, JSON.stringify(saved));
    // 保存が無い端末も印を付ける(以後に利用者が 16px・24px・14px 等を選んでも置き換えない)
    localStorage.setItem(MARKER_SETTINGS_REV_KEY, String(MARKER_SETTINGS_REV));
  } catch { /* 保存を読めない・書けない環境では何もしない(表示は既定値か保存値で続く) */ }
}
// 初期スタイルの読み出し(readMarkerSettings)より前に済ませるため、読み込み時に行う。
// 初めての端末にも印を書くため、使い方ガイドの初回判定では数えない(guide.js の NOT_USAGE_KEYS)
migrateMarkerSettings();

// 設定UIの描画と「規定値に戻す」ボタンの登録(初期化時に一度呼ぶ)
export function initMarkerSettings() {
  renderMarkerSettings();
  el.btnResetMarkerSettings.addEventListener('click', resetMarkerSettings);
}

// マーカーの設定モーダルを開く(マップ画面のメニューから)
export function openMarkerSettingsModal() {
  el.settingsModal.hidden = false;
}

// 全種別のスタイルを地図へ反映する。起動時は、公開データの読込・経路と写真の復元
// (レイヤーやマーカーを作る)より前に呼ぶこと。後で呼ぶと既定の見た目で描かれてしまう。
// settings を省略すると保存済み設定(無ければ config.js の既定値)を使う
export function applyMarkerSettings(settings = readMarkerSettings()) {
  for (const m of MARKER_TYPES) applyMarkerSettingToMap(m.key, settings[m.key]);
}

// 変更不可の属性か(config.js の MARKER_TYPES の locked で指定)
function isLocked(m, attr) {
  return Array.isArray(m.locked) && m.locked.includes(attr);
}

// 保存済みの形状が今も選択肢にあるか(廃止した ✖ 等が保存されている場合に既定値へ戻すため)
function isSelectableShape(shape) {
  return MARKER_SHAPES.includes(shape);
}

// 保存済みの色が #rrggbb 形式か(色の値は SVG 文字列に埋め込むため、それ以外は既定値へ戻す)
function isColor(color) {
  return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
}

// 保存済み設定を既定値で埋めて返す(初期スタイル適用にも使用)。
// 変更不可の属性は保存値があっても既定値を使う。
function readMarkerSettings() {
  const saved = readLocalJSON(MARKER_SETTINGS_KEY) || {};
  const merged = {};
  for (const m of MARKER_TYPES) {
    const s = saved[m.key] || {};
    merged[m.key] = {
      color: (!isLocked(m, 'color') && isColor(s.color) && s.color) || m.color,
      shape: (!isLocked(m, 'shape') && isSelectableShape(s.shape) && s.shape) || m.shape,
      size: Number.isFinite(s.size) ? s.size : m.size
    };
  }
  return merged;
}

function writeMarkerSettings(settings) {
  writeLocalJSON(MARKER_SETTINGS_KEY, settings);
}

function renderMarkerSettings() {
  if (!el.markerSettingsList) return;
  const settings = readMarkerSettings();
  el.markerSettingsList.innerHTML = '';

  for (const m of MARKER_TYPES) {
    const cur = settings[m.key];
    // 表示名は辞書から導出(markerType.<key>)
    const name = t(`markerType.${m.key}`);

    const row = document.createElement('div');
    row.className = 'marker-row';

    const label = document.createElement('span');
    label.className = 'marker-label';
    // 変更不可の属性がある種別は注記番号を付ける(注記文はリスト下部に表示)
    label.textContent = m.note ? `${name} ${noteMark(m.note)}` : name;
    row.appendChild(label);

    const controls = document.createElement('div');
    controls.className = 'marker-controls';

    if (isLocked(m, 'color')) {
      // 変更不可の色は入力部品を使わず、その色で塗った見本を出す。
      // disabled の input[type=color] はブラウザによって薄く描かれ、
      // 実際と違う色(赤→ピンク等)に見えてしまうため
      const swatch = document.createElement('span');
      swatch.className = 'marker-color marker-color-locked';
      swatch.style.backgroundColor = cur.color;
      swatch.setAttribute('role', 'img');
      swatch.setAttribute('aria-label', t('markerSettings.ariaColor', { name }));
      controls.appendChild(swatch);
    } else {
      const colorInput = document.createElement('input');
      colorInput.type = 'color';
      colorInput.className = 'marker-color';
      colorInput.value = cur.color;
      colorInput.setAttribute('aria-label', t('markerSettings.ariaColor', { name }));
      colorInput.addEventListener('input', () => updateMarkerSetting(m.key, 'color', colorInput.value));
      controls.appendChild(colorInput);
    }

    controls.appendChild(buildShapeControl(m, cur.shape, name));

    const sizeInput = document.createElement('input');
    sizeInput.type = 'number';
    sizeInput.className = 'marker-size';
    sizeInput.min = '1';
    sizeInput.max = '50';
    sizeInput.value = String(cur.size);
    sizeInput.setAttribute('aria-label', t('markerSettings.ariaSize', { name }));
    sizeInput.addEventListener('change', () => {
      const v = parseInt(sizeInput.value, 10);
      if (Number.isFinite(v) && v > 0) updateMarkerSetting(m.key, 'size', v);
    });
    controls.appendChild(sizeInput);

    const unit = document.createElement('span');
    unit.className = 'marker-size-unit';
    unit.textContent = 'px';
    controls.appendChild(unit);

    row.appendChild(controls);
    el.markerSettingsList.appendChild(row);
  }

  renderMarkerSettingsNotes();
}

// 形状の見本(一覧の形状欄に出す図形)の一辺(px)と、色を固定しない種別の塗り色。
// 色が固定の種別(通行止め・警戒)と、中に絵のある形状(カメラ)は、中の絵が読めるよう少し大きくする
const SHAPE_PREVIEW_SIZE = 16;
const SHAPE_PREVIEW_SIZE_SIGN = 20;
const SHAPE_PREVIEW_COLOR = '#222';

// 形状の見本は地図のマーカーと同じ SVG で描く。記号の文字(● 等)は端末のフォントに
// よって大きさがばらつく(欧文フォントの ● は ■ の半分ほどになる)ため使わない。
// 色が固定の種別(通行止め・警戒)はその色で、それ以外は文字色で描く
function shapePreviewSVG(m, shape) {
  if (isLocked(m, 'color')) return shapeToSVG(shape, m.color, SHAPE_PREVIEW_SIZE_SIGN);
  if (shape === 'camera') return shapeToSVG(shape, SHAPE_PREVIEW_COLOR, SHAPE_PREVIEW_SIZE_SIGN);
  return shapeToSVG(shape, SHAPE_PREVIEW_COLOR, SHAPE_PREVIEW_SIZE);
}

// 形状の入力部品。一覧を狭くするため形状の見本だけを表示し、ドロップダウンを開いたときは
// 「記号 名称」を並べる。<select> は閉じた表示と選択肢の文字を分けられないので、
// 透明にした <select> を見本の枠に重ねる(開く操作・キー操作・読み上げは <select> が担う)。
// 変更不可の種別は <select> を使わず、見本だけを表示する。
function buildShapeControl(m, shape, name) {
  const box = document.createElement('span');
  box.className = 'marker-shape-box';

  const symbol = document.createElement('span');
  symbol.className = 'marker-shape-symbol';
  symbol.innerHTML = shapePreviewSVG(m, shape);
  box.appendChild(symbol);

  if (isLocked(m, 'shape')) {
    box.classList.add('marker-shape-locked');
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label',
      `${t('markerSettings.ariaShape', { name })}: ${t(`markerShape.${shape}`)}`);
    return box;
  }

  symbol.setAttribute('aria-hidden', 'true');
  const caret = document.createElement('span');
  caret.className = 'marker-shape-caret';
  caret.setAttribute('aria-hidden', 'true');
  box.appendChild(caret);

  const select = document.createElement('select');
  select.className = 'marker-shape';
  select.setAttribute('aria-label', t('markerSettings.ariaShape', { name }));
  for (const value of MARKER_SHAPES) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = `${MARKER_SHAPE_SYMBOLS[value]} ${t(`markerShape.${value}`)}`;
    if (value === shape) opt.selected = true;
    select.appendChild(opt);
  }
  select.addEventListener('change', () => {
    symbol.innerHTML = shapePreviewSVG(m, select.value);
    updateMarkerSetting(m.key, 'shape', select.value);
  });
  box.appendChild(select);
  return box;
}

// 注記番号の表記(ラベルと注記で共用し、日英で書式を揃える)
function noteMark(n) {
  return `(*${n})`;
}

// リスト下部の注記。MARKER_TYPES で使われている注記番号だけを番号順に出す
function renderMarkerSettingsNotes() {
  if (!el.markerSettingsNotes) return;
  el.markerSettingsNotes.innerHTML = '';
  const notes = [...new Set(MARKER_TYPES.map(m => m.note).filter(Boolean))].sort((a, b) => a - b);
  for (const n of notes) {
    const span = document.createElement('span');
    span.textContent = `${noteMark(n)} ${t(`markerSettings.noteText${n}`)}`;
    el.markerSettingsNotes.appendChild(span);
  }
}

function updateMarkerSetting(key, attr, value) {
  const settings = readMarkerSettings();
  const m = MARKER_TYPES.find(x => x.key === key);
  if (!settings[key] || !m || isLocked(m, attr)) return;
  settings[key][attr] = value;
  writeMarkerSettings(settings);
  applyMarkerSettingToMap(key, settings[key]);
}

// 設定変更を地図側へ反映する
function applyMarkerSettingToMap(key, style) {
  STYLE_SETTERS[key]?.(style);
}

// 規定値に戻す: config.js の MARKER_TYPES の値で localStorage を上書きし、
// UI と地図の両方に反映する
function resetMarkerSettings() {
  if (!confirm(t('markerSettings.resetConfirm'))) return;
  const defaults = {};
  for (const m of MARKER_TYPES) {
    defaults[m.key] = { color: m.color, shape: m.shape, size: m.size };
  }
  writeMarkerSettings(defaults);
  renderMarkerSettings();
  applyMarkerSettings(defaults);
}
