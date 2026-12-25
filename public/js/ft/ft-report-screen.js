// 報告の画面(発見報告・処理報告で共通)。仕様は docs/ft-funcspec-found.md(発見報告)と
// docs/ft-funcspec-process.md(処理報告。発見報告との違いだけを書いている)。
// 起動時画面の「報告書作成」→ 始めの画面(ft-report-start.js)から、openReportScreen で開く。
// 倒木報告(docs/ft-funcspec-share.md)から作るときは、その写真・報告の種類・報告者・場所・報告内容が入った状態で始まる。
// ① 写真の選択 →「次へ」→ ② 入力 →「PDF出力」→ ③ ファイル名の確認 → 共有・保存。
// ② の「保存」で、入力した内容と写真をサーバーに保存する(2026-12-25 利用者の指示。ログインが要る。データの仕様は docs/ft-firebase-dbspec.md)。
// 保存した報告書は、始めの画面の「保存した報告書」から ② の画面で開く。作った本人は直す・消すことができ、
// ほかの利用者は見る・PDF を出すことだけができる(欄は書き換えられない)。
// 報告の種類(発見報告・処理報告)は、入力の画面のラジオボタンで選ぶ(2026-12-25 利用者の指示)。
// 違うのは、報告書の表の「報告の種類」の行に出す名前だけ。
// - 画面(モーダル)はここで作る(index.html は書き換えない)。開くたびに作り、閉じたら取り除く。
// - 「保存」を押さずに閉じると、入力した内容は消える(保存した報告書を直しかけているときは、閉じる前に確かめる)。
// - 入力する項目・初期値・候補は、項目設定(ft-item-settings.js。設定の読み書きは ft-report-items.js)に従う。
//   入力しない項目は入力の画面に出さず、報告書では空欄にする。
//   タイトル(1 行目・2 行目)は項目設定の固定値で、入力の画面には出さない。
// - 出力したあとも入力の画面は開いたまま(直してもう一度出力できる)。
// - 写真は変えない・消さない。
// - 「天気・気温を調べる」で、最初の写真の撮影時刻の箕面大滝付近の天気・気温を Open-Meteo から取って入れる(ft-weather.js)。
// - 背景(画面の外側)を押しても閉じない(入力した内容をうっかり失わないため)。閉じるのは「×」「閉じる」だけ。
// - 画面の要素の id(ftFound…)・class(ft-found-…)は、発見報告を先に作ったときの名前のまま(処理報告でも同じものを使う)。
import { getPhotos, getPhoto, getPhotoThumbUrl } from '../photo/photos.js';
import { blurActiveElement } from '../common/ui.js';
import { showToast } from '../common/messages.js';
import { downloadBlob } from '../common/file-export.js';
import { errorText } from '../common/utils.js';
import { createPhotoPicker } from './ft-photo-picker.js';
import {
  FT_REPORT_MAX_PHOTOS, circledNumber, buildDateRange, formatPhotoTime, todayInputDate,
  defaultCaption, buildReport, defaultReportFileName, sanitizeFileName, loadMapFeatures, findNearestPoint,
  bearingDegrees, directionName8
} from './ft-report-data.js';
import { FT_MAP_WARN_ZOOM } from './ft-report-map.js';
import { estimateReportMapZoom, buildReportPdf } from './ft-report-layout.js';
import { reportTypeFieldHtml, openBusy } from './ft-ui.js';
import { REPORT_ITEMS, hasDefault, hasCandidates, loadItemSettings } from './ft-report-items.js';
import { fetchMinohWeather, WEATHER_SOURCE } from './ft-weather.js';
import { requireLogin } from './ft-login.js';
import { isServerReady, serverErrorText, newReportId, saveActivityReport, deleteActivityReport } from './ft-server.js';

// 写真の見出し 1 つの長さの上限
const CAPTION_MAX = REPORT_ITEMS.find((item) => item.key === 'captions').maxLength;

// 開いている間の状態(閉じたら null)
let state = null;

// ===== 開く・閉じる =====
// treeReport: もとにする倒木報告({ id, reportType, reporterName, place, body, photos(画像付き) })
// saved:      保存した報告書(ft-server.js の loadActivityReport で読んだもの)
// me:         ログインしている人のメールアドレス(saved を作った本人かどうかを見る)
// treeReport も saved も無いときは、端末の写真から新しく作る。
// 開けたら true、開けなかったら(写真が無いなど)false を返す
export function openReportScreen({ treeReport = null, saved = null, me = '' } = {}) {
  if (state) return false;
  const readOnly = Boolean(saved) && saved.createdBy !== me;
  let source;
  // 保存した報告書を直すときは、この端末の写真も足せる
  if (saved) source = reportPhotoSource(saved.photos, !readOnly);
  else source = treeReport?.photos.length > 0 ? reportPhotoSource(treeReport.photos) : devicePhotoSource();
  if (source.photos.length === 0) {
    showToast('写真がありません。地図画面の「写真を撮影」で倒木の写真を撮ってください。', { durationSec: 5 });
    return false;
  }
  state = {
    el: null,
    settings: saved ? savedSettings(saved) : loadItemSettings('report'), // 項目設定(入力する項目・初期値・候補)
    treeReport,
    // サーバーに保存する報告書
    //   id           … 新しいものは、最初に「保存」を押したときに決める(id に保存の日時が入るため)。
    //                  保存に失敗してやり直しても同じものを使う(二重に保存しないため)
    //   stored       … もうサーバーにあるか(保存したか、保存したものを開いた)
    //   readOnly     … ほかの人が作ったもの(見る・PDF を出すだけ)
    //   uploaded     … 画像を送り終えた写真の id(→ ft-server.js の saveWithPhotos)
    //   savedKey     … 最後に保存した中身(→ contentKey。閉じるときに、直しかけかどうかを見る)
    doc: {
      id: saved?.id ?? null,
      stored: Boolean(saved),
      readOnly,
      createdBy: saved?.createdBy ?? '',
      treeReportId: saved?.treeReportId ?? treeReport?.id ?? '',
      uploaded: new Set(),
      savedKey: ''
    },
    source,                // 選べる写真(この端末の写真か、倒木報告の写真)
    // 選んだ写真の id(選んだ順)。倒木報告・保存した報告書の写真は、初めから全部を選んでおく
    selected: (saved ?? (source.fromReport ? treeReport : null))?.photos.map((p) => p.id) ?? [],
    picker: null,
    captions: new Map(saved?.photos.map((p) => [p.id, p.caption || ''])),   // 写真の id → 見出し(選び直しても残す)
    dateKey: null,         // 日時の欄を作ったときの写真の組
    features: null,        // 地図データ(緊急ポイント・ルート)
    featuresPromise: null,
    pdf: null,             // 作った PDF と、そのときの報告書の中身
    busy: false,
    weatherBusy: false     // 天気・気温を調べている間
  };
  state.featuresPromise = loadMapFeatures();
  buildDom();
  if (saved) applySaved(saved);
  renderDocState();
  renderPhotoGrid();
  if (saved) {
    showInputStep();
    state.doc.savedKey = contentKey();
  } else {
    showStep('select');
  }
  return true;
}

// 保存した報告書を開くときの項目設定。
// タイトルは保存したものを使い、入力しない項目でも、中身があれば出す(見えないまま残さないため)
function savedSettings(saved) {
  const settings = loadItemSettings('report');
  settings.title.default = saved.title;
  const filled = (key) => {
    if (key === 'captions') return saved.photos.some((p) => p.caption);
    if (key === 'temperature') return saved.temperature !== null;
    return Boolean(saved[key]);
  };
  for (const item of REPORT_ITEMS) if (filled(item.key)) settings[item.key].enabled = true;
  return settings;
}

// ===== 選べる写真 =====
// photos: 写真の一覧、get(id): 写真(無ければ null)、thumb(id): 縮小画像の URL(Promise)、close: 後始末
// この端末の写真(開いている間に消されることがあるので、get は毎回 photos.js に聞く)
function devicePhotoSource() {
  return { fromReport: false, photos: getPhotos(), get: getPhoto, thumb: getPhotoThumbUrl, close() {} };
}

// 倒木報告・保存した報告書の写真(サーバーから読んだもの。最大 20 枚なので、縮小せずそのまま出す)。
// withDevice が true なら、その後にこの端末の写真も並べる(同じ写真は 1 回だけ)
function reportPhotoSource(photos, withDevice = false) {
  const urls = new Map(photos.map((p) => [p.id, URL.createObjectURL(p.blob)]));
  return {
    fromReport: true,
    photos: withDevice ? [...photos, ...getPhotos().filter((p) => !urls.has(p.id))] : photos,
    get: (id) => photos.find((p) => p.id === id) || (withDevice ? getPhoto(id) : null),
    thumb: (id) => (urls.has(id) || !withDevice ? Promise.resolve(urls.get(id) ?? null) : getPhotoThumbUrl(id)),
    close() { for (const url of urls.values()) URL.revokeObjectURL(url); }
  };
}

// 写真の選択の画面の説明
function selectNote() {
  if (state.doc.stored) return `報告書に入れる写真を、番号を付けたい順に押してください（${FT_REPORT_MAX_PHOTOS} 枚まで）。もう一度押すと外れます。報告書に入っている写真が先に、その後にこの端末の写真が並びます。`;
  if (state.source.fromReport) return '倒木報告の写真です。報告書に入れない写真は、押して外してください。外してからもう一度押すと、番号が最後になります。';
  const note = `報告に入れる写真を、番号を付けたい順に押してください（${FT_REPORT_MAX_PHOTOS} 枚まで）。もう一度押すと外れます。`;
  return state.treeReport ? `この倒木報告には写真がありません。この端末の写真から選んでください。${note}` : note;
}

function closeReportScreen() {
  if (!state || state.busy) return;
  const { doc } = state;
  if (doc.stored && !doc.readOnly && contentKey() !== doc.savedKey
    && !window.confirm('保存していない変更は消えます。\n報告書を閉じますか。')) return;
  removeReportScreen();
}

function removeReportScreen() {
  blurActiveElement();
  state.picker?.close();
  state.source.close();
  for (const node of [state.el.modal, state.el.exportModal, state.el.busy]) node.remove();
  state = null;
}

// ===== 画面を作る =====
function buildDom() {
  const modal = document.createElement('div');
  modal.className = 'modal ft-found-modal';
  modal.id = 'ftFoundModal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'ftFoundTitle');
  modal.innerHTML = `
    <div class="modal-backdrop"></div>
    <div class="modal-panel ft-found-panel" role="document">
      <header class="modal-header">
        <h2 id="ftFoundTitle">報告書作成</h2>
        <button type="button" class="btn-icon" data-ft-close aria-label="閉じる">×</button>
      </header>

      <div class="modal-body" data-step="select">
        <p class="modal-subtitle">${selectNote()}</p>
        <div class="photo-list-grid" data-ft-grid></div>
        <p class="ft-found-count" data-ft-count></p>
        <div class="button-group button-group-row">
          <button type="button" class="btn btn-primary" data-ft-next>次へ</button>
          <button type="button" class="btn btn-neutral" data-ft-close>閉じる</button>
        </div>
      </div>

      <div class="modal-body" data-step="input" hidden>
        <p class="modal-subtitle" data-ft-doc-note></p>
        <p class="ft-found-warn" data-ft-warn hidden>写真の範囲が広いため、地図の縮尺が小さくなります。地図は 1 枚なので、必要なら報告を分けてください。</p>
        <!-- 各欄の data-ft-item は項目設定の項目(ft-report-items.js の REPORT_ITEMS の key)。
             入力しない項目の欄は隠し、初期値と候補は applySettings で入れる -->
        <div class="ft-form">
          ${reportTypeFieldHtml('ftfReportType')}
          <div class="ft-field" data-ft-item="caseId">
            <label for="ftfCaseId">案件番号</label>
            <input type="text" id="ftfCaseId" autocomplete="off" />
          </div>
          <div class="ft-field" data-ft-item="subject">
            <label for="ftfSubject">対象案件</label>
            <input type="text" id="ftfSubject" autocomplete="off" />
          </div>
          <div class="ft-field" data-ft-item="date">
            <label for="ftfDate">日時</label>
            <input type="text" id="ftfDate" autocomplete="off" />
          </div>
          <!-- 天気・気温(幅は狭く)と、その右の「天気・気温を調べる」(ft-weather.js)。
               ボタンと説明は、天気・気温の両方を入力しないときは出さない -->
          <div class="ft-field-row ft-weather-row">
            <div class="ft-field" data-ft-item="weather">
              <label for="ftfWeather">天気</label>
              <input type="text" id="ftfWeather" autocomplete="off" />
            </div>
            <div class="ft-field" data-ft-item="temperature">
              <label for="ftfTemperature">気温（℃）</label>
              <input type="number" id="ftfTemperature" step="any" />
            </div>
            <div class="ft-weather-tool" data-ft-weather-tool>
              <button type="button" class="btn btn-secondary ft-weather-btn" data-ft-weather>天気・気温を調べる</button>
            </div>
          </div>
          <p class="ft-weather-note" data-ft-weather-note></p>
          <div class="ft-field" data-ft-item="writer">
            <label for="ftfWriter">記入者</label>
            <input type="text" id="ftfWriter" autocomplete="off" />
          </div>
          <div class="ft-field" data-ft-item="place">
            <label for="ftfPlace">場所</label>
            <input type="text" id="ftfPlace" autocomplete="off" />
            <div class="ft-found-ref" data-ft-ref hidden>
              <p class="ft-found-ref-title">参考：写真に近い緊急ポイント（報告書には出ません）</p>
              <ul data-ft-ref-list></ul>
            </div>
          </div>
          <div class="ft-field" data-ft-item="reportTo">
            <label for="ftfReportTo">通報先</label>
            <input type="text" id="ftfReportTo" autocomplete="off" />
          </div>
          <div class="ft-field-row">
            <div class="ft-field" data-ft-item="reportMeans">
              <label for="ftfReportMeans">通報手段</label>
              <input type="text" id="ftfReportMeans" autocomplete="off" />
            </div>
            <div class="ft-field" data-ft-item="reportDate">
              <label for="ftfReportDate">通報日時</label>
              <input type="date" id="ftfReportDate" value="${todayInputDate()}" />
            </div>
          </div>
          <div class="ft-field" data-ft-item="participants">
            <label for="ftfParticipants">参加者</label>
            <input type="text" id="ftfParticipants" autocomplete="off" />
          </div>
          <div class="ft-field" data-ft-item="body">
            <label for="ftfBody">活動内容</label>
            <textarea id="ftfBody" rows="4"></textarea>
          </div>
          <div class="ft-field" data-ft-item="captions">
            <span class="ft-field-title">写真の見出し</span>
            <div class="ft-caption-list" data-ft-captions></div>
          </div>
          <fieldset class="ft-choice" data-ft-item="contactReportTo">
            <legend>通報先へ連絡</legend>
            <label><input type="radio" name="ftfContactReportTo" value="要" />要</label>
            <label><input type="radio" name="ftfContactReportTo" value="不要" />不要</label>
            <label><input type="radio" name="ftfContactReportTo" value="" checked />未選択</label>
          </fieldset>
          <fieldset class="ft-choice" data-ft-item="contactGov">
            <legend>行政への連絡</legend>
            <label><input type="radio" name="ftfContactGov" value="要" />要</label>
            <label><input type="radio" name="ftfContactGov" value="不要" />不要</label>
            <label><input type="radio" name="ftfContactGov" value="" checked />未選択</label>
          </fieldset>
          <div class="ft-field" data-ft-item="notes">
            <label for="ftfNotes">連絡事項</label>
            <textarea id="ftfNotes" rows="3"></textarea>
          </div>        </div>
        <div class="button-group button-group-row">
          <button type="button" class="btn btn-primary" data-ft-store>保存</button>
          <button type="button" class="btn btn-primary" data-ft-output>PDF出力</button>
        </div>
        <div class="button-group ft-items-reset">
          <button type="button" class="btn btn-neutral" data-ft-back>戻る</button>
          <button type="button" class="btn btn-neutral" data-ft-close data-ft-close-view>閉じる</button>
          <button type="button" class="btn btn-danger" data-ft-delete>この報告書を削除</button>
        </div>
      </div>
    </div>`;

  // ファイル名の確認(③)
  const exportModal = document.createElement('div');
  exportModal.className = 'modal';
  exportModal.id = 'ftFoundExportModal';
  exportModal.hidden = true;
  exportModal.setAttribute('role', 'dialog');
  exportModal.setAttribute('aria-modal', 'true');
  exportModal.setAttribute('aria-labelledby', 'ftFoundExportTitle');
  exportModal.innerHTML = `
    <div class="modal-backdrop" data-ft-export-cancel></div>
    <div class="modal-panel" role="document">
      <header class="modal-header">
        <h2 id="ftFoundExportTitle">報告書の出力（PDF）</h2>
        <button type="button" class="btn-icon" data-ft-export-cancel aria-label="閉じる">×</button>
      </header>
      <div class="modal-body">
        <div class="track-export-row">
          <label class="track-export-label" for="ftFoundFileName">ファイル名</label>
          <input type="text" id="ftFoundFileName" autocomplete="off" />
        </div>
        <p class="modal-note" data-ft-export-note></p>
        <div class="button-group button-group-row">
          <button type="button" class="btn btn-primary" data-ft-share>共有</button>
          <button type="button" class="btn btn-primary" data-ft-save>保存</button>
        </div>
        <div class="button-group ft-found-export-cancel">
          <button type="button" class="btn btn-neutral" data-ft-export-cancel>キャンセル</button>
        </div>
      </div>
    </div>`;

  // 作っている間の表示(操作を受け付けない)
  const busy = document.createElement('div');
  busy.className = 'blocking-overlay';
  busy.hidden = true;
  busy.setAttribute('role', 'alertdialog');
  busy.setAttribute('aria-modal', 'true');
  busy.setAttribute('aria-busy', 'true');
  busy.innerHTML = `
    <div class="blocking-overlay-panel" role="document">
      <div class="blocking-spinner" aria-hidden="true"></div>
      <p class="blocking-overlay-text">報告書を作っています。しばらくお待ちください。</p>
    </div>`;

  document.body.append(modal, exportModal, busy);

  const q = (sel) => modal.querySelector(sel);
  state.el = {
    modal, exportModal, busy,
    heading: q('#ftFoundTitle'),   // 画面の見出し(報告書のタイトルは項目設定の固定値で、入力の欄は無い)
    caseId: q('#ftfCaseId'),
    selectBody: q('[data-step="select"]'),
    inputBody: q('[data-step="input"]'),
    grid: q('[data-ft-grid]'),
    count: q('[data-ft-count]'),
    next: q('[data-ft-next]'),
    warn: q('[data-ft-warn]'),
    ref: q('[data-ft-ref]'),
    refList: q('[data-ft-ref-list]'),
    captions: q('[data-ft-captions]'),
    date: q('#ftfDate'),
    weather: q('#ftfWeather'),
    temperature: q('#ftfTemperature'),
    writer: q('#ftfWriter'),
    subject: q('#ftfSubject'),
    place: q('#ftfPlace'),
    reportTo: q('#ftfReportTo'),
    reportMeans: q('#ftfReportMeans'),
    reportDate: q('#ftfReportDate'),
    participants: q('#ftfParticipants'),
    body: q('#ftfBody'),
    notes: q('#ftfNotes'),
    docNote: q('[data-ft-doc-note]'),
    store: q('[data-ft-store]'),
    back: q('[data-ft-back]'),
    closeView: q('[data-ft-close-view]'),
    remove: q('[data-ft-delete]'),
    weatherTool: q('[data-ft-weather-tool]'),
    weatherBtn: q('[data-ft-weather]'),
    weatherNote: q('[data-ft-weather-note]'),
    fileName: exportModal.querySelector('#ftFoundFileName'),
    exportNote: exportModal.querySelector('[data-ft-export-note]'),
    share: exportModal.querySelector('[data-ft-share]'),
    save: exportModal.querySelector('[data-ft-save]')
  };

  modal.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-ft-close')) closeReportScreen();
    else if (t.hasAttribute('data-ft-next')) showInputStep();
    else if (t.hasAttribute('data-ft-back')) showStep('select');
    else if (t.hasAttribute('data-ft-output')) startOutput();
    else if (t.hasAttribute('data-ft-store')) storeReport();
    else if (t.hasAttribute('data-ft-delete')) removeStored();
    else if (t.hasAttribute('data-ft-weather')) lookupWeather();
  });
  exportModal.addEventListener('click', (e) => {
    const t = e.target.closest('[data-ft-export-cancel], [data-ft-share], [data-ft-save]');
    if (!t) return;
    if (t.hasAttribute('data-ft-export-cancel')) closeExportModal();
    else if (t.hasAttribute('data-ft-share')) sharePdf();
    else if (t.hasAttribute('data-ft-save')) savePdf();
  });

  applySettings();
  applyTreeReport();
}

// 倒木報告から作るとき: 報告の種類を報告の種類に、報告者を記入者に、場所を場所に、報告内容を活動内容に入れる(空なら、項目設定の初期値のまま)。
// 項目設定で「入力する」を外した項目には入れない
function applyTreeReport() {
  const { el, treeReport } = state;
  if (!treeReport) return;
  if (isEnabled('reportType') && treeReport.reportType) {
    for (const radio of el.modal.querySelectorAll('input[name="ftfReportType"]')) radio.checked = radio.value === treeReport.reportType;
  }
  if (isEnabled('writer') && treeReport.reporterName) el.writer.value = treeReport.reporterName;
  if (isEnabled('place') && treeReport.place) el.place.value = treeReport.place;
  if (isEnabled('body') && treeReport.body) el.body.value = treeReport.body;
}

// 保存した報告書の中身を、入力の画面に入れる(項目設定の初期値は使わない)
function applySaved(saved) {
  const { el } = state;
  for (const { key, kind } of REPORT_ITEMS) {
    if (key === 'title' || key === 'captions') continue;   // タイトルは savedSettings、見出しは captions で入れてある
    if (kind === 'choice') {
      for (const radio of el.modal.querySelectorAll(`[data-ft-item="${key}"] input`)) radio.checked = radio.value === saved[key];
    } else {
      el[key].value = saved[key] ?? '';
    }
  }
}

// 保存したかどうか・作った本人かどうかに合わせて、説明とボタンを出し分ける
function renderDocState() {
  const { el, doc } = state;
  if (doc.readOnly) {
    el.docNote.textContent = `${doc.createdBy} が作った報告書です。見ることと、PDF の出力ができます。`;
    for (const input of el.modal.querySelectorAll('.ft-form input, .ft-form textarea')) lockInput(input);
    el.weatherTool.hidden = true;
    el.weatherNote.hidden = true;
  } else if (doc.stored) {
    el.docNote.textContent = '保存した報告書です。直した後に「保存」を押すと、サーバーの報告書が書き換わります。';
  } else {
    el.docNote.textContent = isServerReady()
      ? '「保存」を押すと、写真と撮影地点を含めてサーバーに保存され、登録された利用者が見られるようになります。保存しなくても、PDF を出力できます。'
      : 'サーバー（Firebase）の準備がまだできていないため、保存はできません。PDF は出力できます。';
  }
  el.store.hidden = doc.readOnly;
  el.back.hidden = doc.readOnly;
  el.closeView.hidden = !doc.readOnly;
  el.remove.hidden = !doc.stored || doc.readOnly;
}

// 書き換えられない欄にする(文字の欄は、長い文を動かして読めるように readOnly にする)
function lockInput(input) {
  if (input.type === 'radio' || input.type === 'date') input.disabled = true;
  else input.readOnly = true;
}

// 項目設定を入力の画面に当てはめる: 入力しない項目の欄を隠し、初期値と候補を入れる
function applySettings() {
  const { el, settings } = state;
  for (const item of REPORT_ITEMS) {
    const s = settings[item.key];
    const field = el.modal.querySelector(`[data-ft-item="${item.key}"]`);
    if (field) field.hidden = !s.enabled;
    if (item.maxLength && el[item.key]) el[item.key].maxLength = item.maxLength;
    if (!s.enabled) continue;
    if (item.kind === 'choice') {
      const radio = el.modal.querySelector(`[data-ft-item="${item.key}"] input[value="${s.default}"]`);
      if (radio) radio.checked = true;
    } else if (hasDefault(item) && el[item.key]) {
      el[item.key].value = s.default;
    }
    if (hasCandidates(item) && s.candidates.length > 0 && el[item.key]) {
      const list = document.createElement('datalist');
      list.id = `ftfList-${item.key}`;
      for (const c of s.candidates) {
        const opt = document.createElement('option');
        opt.value = c;
        list.append(opt);
      }
      el.inputBody.append(list);
      el[item.key].setAttribute('list', list.id);
    }
  }
  // 天気・気温を調べるボタンと説明は、天気か気温のどちらかを入力するときだけ出す
  el.weatherTool.hidden = !settings.weather.enabled && !settings.temperature.enabled;
  el.weatherNote.hidden = el.weatherTool.hidden;
  // 並べた欄が全部隠れたら、行ごと隠す
  for (const row of el.modal.querySelectorAll('.ft-field-row')) {
    row.hidden = [...row.children].every((c) => c.hidden);
  }
}

// 項目を入力するかどうか(項目設定)
function isEnabled(key) {
  return state.settings[key]?.enabled !== false;
}

function showStep(step) {
  blurActiveElement();
  const { el } = state;
  el.selectBody.hidden = step !== 'select';
  el.inputBody.hidden = step !== 'input';
  el.heading.textContent = `報告書作成${step === 'select' ? '（写真の選択）' : '（入力）'}`;
  (step === 'select' ? el.selectBody : el.inputBody).scrollTop = 0;
}

// ===== ① 写真の選択 =====
function renderPhotoGrid() {
  const { el, source, selected } = state;
  state.picker = createPhotoPicker({
    grid: el.grid, scroller: el.selectBody, count: el.count,
    photos: source.photos, getThumb: source.thumb, selected,
    onChange: () => { el.next.disabled = selected.length === 0; }
  });
}

// 選んだ写真(選んだ順)。開いている間に消された写真は除く
function selectedPhotos() {
  return state.selected.map((id) => state.source.get(id)).filter(Boolean);
}

// ===== ② 入力 =====
function showInputStep() {
  const photos = selectedPhotos();
  if (photos.length === 0) return;
  const { el } = state;
  // 写真を選び直したら、日時の欄を作り直す(手で書き換えていても入れ直す。仕様 4.3)
  const key = photos.map((p) => p.id).sort().join(',');
  if (key !== state.dateKey) {
    // 保存した報告書を開いたときは、保存した日時のまま(写真を選び直したら作り直す)
    const keepDate = state.dateKey === null && state.doc.stored;
    if (isEnabled('date') && !keepDate) el.date.value = buildDateRange(photos);
    state.dateKey = key;
    resetWeatherTool(photos);
  }
  if (isEnabled('captions')) renderCaptions(photos);
  if (isEnabled('place')) renderPlaceRef(photos);
  el.warn.hidden = estimateReportMapZoom(photos.map((p) => [p.lat, p.lng])) >= FT_MAP_WARN_ZOOM;
  showStep('input');
}

// 写真の見出し(写真ごとに 1 行。番号を前に付けて表示する)
function renderCaptions(photos) {
  const { el } = state;
  el.captions.textContent = '';
  photos.forEach((photo, i) => {
    // 見出しの初めの値は写真の名前。直した見出しは、選び直しても残す
    if (!state.captions.has(photo.id)) state.captions.set(photo.id, defaultCaption(photo));
    const row = document.createElement('div');
    row.className = 'ft-caption-row';
    const img = document.createElement('img');
    img.alt = '';
    state.source.thumb(photo.id).then((url) => { if (url) img.src = url; });
    const no = document.createElement('span');
    no.className = 'ft-caption-no';
    no.textContent = circledNumber(i + 1);
    const input = document.createElement('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.value = state.captions.get(photo.id) ?? '';
    input.maxLength = CAPTION_MAX;
    if (state.doc.readOnly) lockInput(input);
    input.setAttribute('aria-label', `写真${circledNumber(i + 1)}の見出し`);
    input.addEventListener('input', () => state?.captions.set(photo.id, input.value));
    row.append(img, no, input);
    el.captions.append(row);
  });
}

// 場所の参考: 写真ごとに最も近い緊急ポイント(1 km 以内。仕様 4.4)。地図データが無ければ出さない
function renderPlaceRef(photos) {
  const { el } = state;
  el.ref.hidden = true;
  state.featuresPromise.then((features) => {
    if (!state || state.el !== el) return;
    state.features = features;
    if (!features?.points?.length) return;
    el.refList.textContent = '';
    photos.forEach((photo, i) => {
      const li = document.createElement('li');
      const near = findNearestPoint(features.points, photo.lat, photo.lng, 1000);
      if (near) {
        const m = near.meters < 100 ? Math.round(near.meters) : Math.round(near.meters / 10) * 10;
        // 方角は、緊急ポイントから見た写真の撮影地点の向き(8 方位)。0m のときは向きが決まらないので出さない
        const dir = m > 0
          ? `${directionName8(bearingDegrees(near.point.lat, near.point.lng, photo.lat, photo.lng))}方向に`
          : '';
        li.textContent = `${circledNumber(i + 1)} ${near.point.id} ${near.point.name}（${dir}約 ${m}m）`;
      } else {
        li.textContent = `${circledNumber(i + 1)} 近くに緊急ポイントなし`;
      }
      el.refList.append(li);
    });
    el.ref.hidden = false;
  });
}

// ===== 天気・気温を調べる(仕様 4.6) =====
// 調べる時刻は、選んだ写真のうち撮影日時が分かるものの最も早い時刻(日時の欄の始まりと同じ)
function weatherTime(photos) {
  const times = photos.map((p) => p.timeMs).filter((t) => Number.isFinite(t));
  return times.length > 0 ? Math.min(...times) : null;
}

// 写真を選び直したとき: ボタンと説明を、選んだ写真に合わせて出し直す
function resetWeatherTool(photos) {
  const { el } = state;
  const t = weatherTime(photos);
  el.weatherBtn.disabled = t === null;
  el.weatherNote.textContent = t === null
    ? '撮影日時が分かる写真が無いため、調べられません。'
    : `${formatPhotoTime(t)} の、箕面大滝付近の天気と気温を入れます（Open-Meteo.com の気象モデルの推定値。インターネットにつながっているときだけ）。`;
}

async function lookupWeather() {
  if (!state || state.weatherBusy) return;
  const { el } = state;
  const t = weatherTime(selectedPhotos());
  if (t === null) return;
  state.weatherBusy = true;
  el.weatherBtn.disabled = true;
  el.weatherBtn.textContent = '調べています…';
  try {
    const result = await fetchMinohWeather(t);
    if (!state || state.el !== el) return;
    if (isEnabled('weather') && result.weather) el.weather.value = result.weather;
    if (isEnabled('temperature') && result.temperature !== null) el.temperature.value = String(result.temperature);
    const [, m, d, h] = result.hour.match(/^\d{4}-(\d{2})-(\d{2})T(\d{2})/) || [];
    el.weatherNote.textContent = `${m}/${d} ${Number(h)}時台の値を入れました（直してかまいません）。${WEATHER_SOURCE}`;
  } catch (err) {
    // 圏外などで通信できないときは TypeError(英語の文)になるので、日本語に直して出す
    const reason = err instanceof TypeError ? '通信できません' : errorText(err);
    showToast(`天気・気温を取得できませんでした（${reason}）`, { durationSec: 5 });
  } finally {
    if (state && state.el === el) {
      state.weatherBusy = false;
      el.weatherBtn.disabled = false;
      el.weatherBtn.textContent = '天気・気温を調べる';
    }
  }
}

function checkedValue(name) {
  return state.el.modal.querySelector(`input[name="${name}"]:checked`)?.value ?? '';
}

// 入力の画面の値。入力しない項目(項目設定)は空にする(報告書では空欄)。
// タイトルは項目設定の固定値(1 行目と 2 行目を改行でつないだもの)
function collectInput() {
  const { el } = state;
  const input = {
    title: state.settings.title.default,
    reportType: checkedValue('ftfReportType'),
    caseId: el.caseId.value,
    subject: el.subject.value,
    date: el.date.value,
    weather: el.weather.value,
    temperature: el.temperature.value,
    writer: el.writer.value,
    place: el.place.value,
    reportTo: el.reportTo.value,
    reportMeans: el.reportMeans.value,
    reportDate: el.reportDate.value,
    participants: el.participants.value,
    body: el.body.value,
    contactReportTo: checkedValue('ftfContactReportTo'),
    contactGov: checkedValue('ftfContactGov'),
    notes: el.notes.value,
    captions: state.captions
  };
  for (const item of REPORT_ITEMS) {
    if (isEnabled(item.key)) continue;
    input[item.key] = item.key === 'captions' ? new Map() : '';
  }
  return input;
}

// ===== 保存(サーバー) =====
// サーバーに保存する中身(ft-server.js の saveActivityReport に渡す形)
function contentToStore() {
  const { captions, temperature, ...texts } = collectInput();
  for (const key of Object.keys(texts)) if (key !== 'title') texts[key] = texts[key].trim();
  return {
    ...texts,
    temperature: temperature === '' ? null : Number(temperature),
    treeReportId: state.doc.treeReportId,
    photos: selectedPhotos().map(({ id, name, timeMs, lat, lng, blob }) => (
      { id, name, timeMs, lat, lng, blob, caption: (captions.get(id) ?? '').trim() }))
  };
}

// 保存する中身を比べるための文字(写真の画像は含まない)
function contentKey() {
  return JSON.stringify(contentToStore(), (key, value) => (key === 'blob' ? undefined : value));
}

// 長すぎる項目の知らせ(無ければ空)。入力欄にも上限があるが、項目設定の初期値や倒木報告から入れた値は、上限を超えることがある
function tooLongText(report) {
  for (const { key, label, maxLength } of REPORT_ITEMS) {
    if (!maxLength) continue;
    let values = [report[key]];
    if (key === 'title') values = report.title.split('\n');
    else if (key === 'captions') values = report.photos.map((p) => p.caption);
    if (values.some((v) => v.length > maxLength)) return `${label}は ${maxLength} 字までにしてください`;
  }
  return '';
}

async function storeReport() {
  if (!state || state.busy) return;
  blurActiveElement();
  const { el, doc } = state;
  if (!isServerReady()) {
    showToast('サーバー（Firebase）の準備がまだできていないため、保存できません', { durationSec: 5 });
    return;
  }
  const report = contentToStore();
  if (report.photos.length === 0) {
    showToast('写真がありません。「戻る」で写真を選び直してください', { durationSec: 5 });
    return;
  }
  const tooLong = tooLongText(report);
  if (tooLong) {
    showToast(tooLong, { durationSec: 5 });
    return;
  }
  const session = await requireLogin();
  if (!session || state?.el !== el) return;
  doc.id ??= newReportId();
  const ok = await runServer('報告書を保存しています。', '保存できませんでした。入れた内容は残っています', (busy) => (
    saveActivityReport(doc.id, report, {
      me: session.email,
      isEdit: doc.stored,
      uploaded: doc.uploaded,
      onProgress: (n, total) => busy.setText(`写真を送っています（${n} / ${total}）。`)
    })));
  if (!ok) return;
  doc.stored = true;
  doc.uploaded.clear();   // この後に外した写真を、もう一度足したときに、画像を送り直すため
  doc.savedKey = contentKey();
  renderDocState();
  showToast('報告書を保存しました');
}

async function removeStored() {
  if (!state || state.busy) return;
  if (!window.confirm('この報告書を、写真も含めてサーバーから削除しますか。\n元に戻せません。もとの倒木報告と、この端末の写真は消えません。')) return;
  const { doc } = state;
  if (!await runServer('報告書を削除しています。', '削除できませんでした', () => deleteActivityReport(doc.id))) return;
  removeReportScreen();
  showToast('報告書を削除しました');
}

// サーバーとやり取りする間、操作を受け付けない表示を出す。失敗したら「what（理由）」と知らせて false を返す
async function runServer(text, what, task) {
  blurActiveElement();
  state.busy = true;
  const busy = openBusy(text);
  try {
    await task(busy);
    return true;
  } catch (err) {
    console.error(`[ft] ${what}:`, err);
    showToast(`${what}（${serverErrorText(err)}）`, { durationSec: 6 });
    return false;
  } finally {
    busy.close();
    state.busy = false;
  }
}

// ===== ③ 出力 =====
function setBusy(on) {
  state.busy = on;
  state.el.busy.hidden = !on;
}

async function startOutput() {
  if (!state || state.busy) return;
  blurActiveElement();
  const photos = selectedPhotos();
  if (photos.length === 0) return;
  const report = buildReport(collectInput(), photos);
  setBusy(true);
  let result;
  try {
    result = await buildReportPdf(report, await state.featuresPromise);
  } catch (err) {
    console.error('[ft] 報告書を作れませんでした:', err);
    showToast(`報告書を作れませんでした（${errorText(err)}）`, { durationSec: 5 });
    return;
  } finally {
    if (state) setBusy(false);
  }
  if (!state) return;
  state.pdf = { ...result, report };
  if (result.missingTiles > 0) showToast('地図の一部を取得できませんでした');
  openExportModal(defaultReportFileName(report), result.pageCount);
}

// 共有メニューで PDF を渡せるか
function canSharePdf() {
  try {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function'
      && navigator.canShare({ files: [new File(['%PDF'], 'check.pdf', { type: 'application/pdf' })] });
  } catch {
    return false;
  }
}

function openExportModal(name, pageCount) {
  const { el } = state;
  el.fileName.value = name;
  el.exportNote.textContent = `${pageCount} ページの PDF です。ファイル名の後ろに「.pdf」が付きます。`;
  el.share.hidden = !canSharePdf();
  el.exportModal.hidden = false;
}

function closeExportModal() {
  blurActiveElement();
  if (state) state.el.exportModal.hidden = true;
}

// ファイル名(拡張子なし)。空なら既定の名前
function exportFileName() {
  const typed = sanitizeFileName(state.el.fileName.value.replace(/\.pdf$/i, ''));
  return typed || defaultReportFileName(state.pdf.report);
}

// 共有: 押した操作の中で、待たずに共有の画面を開く(待つと、端末によっては開けなくなる)
async function sharePdf() {
  if (!state?.pdf) return;
  const name = exportFileName();
  const file = new File([state.pdf.blob], `${name}.pdf`, { type: 'application/pdf' });
  try {
    await navigator.share({ files: [file], title: name });
  } catch (err) {
    if (err?.name === 'AbortError') return;   // 共有の画面を閉じた(ファイル名の確認に戻る)
    showToast(`共有できませんでした（${errorText(err)}）`, { durationSec: 5 });
    return;
  }
  closeExportModal();
  showToast('報告書を共有しました');
}

// 保存: 端末に保存(ダウンロード)。保存されたかどうかはアプリに分からないので、完了の知らせは出さない
function savePdf() {
  if (!state?.pdf) return;
  const name = exportFileName();
  downloadBlob(state.pdf.blob, `${name}.pdf`);
  closeExportModal();
}
