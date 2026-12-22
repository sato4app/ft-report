// 地図に重ねる表示(オーバーレイ)の描画
// - 緊急ポイント / ハイキング(ルート + スポット) / 通行止め・通行困難地点と使用禁止施設 の3つのレイヤー
//   (通行止め・使用禁止施設は、規制開始日を迎えたものだけを描く。hasRestrictionStarted)
// - マーカーの設定によるスタイル(setOverlayStyle)と、ハイキングマップ表示での表示・非表示(setOverlaysVisible)
// - ポップアップと、ルートを押したときに近くのポイントを優先する処理
// - 場所を検索の対象にする地図データ(getSearchablePlaces)
// 表示データは published-data.js が取得して渡す(本モジュールは描画専用)。
import * as L from 'leaflet';
import { getMap, TAP_TOLERANCE } from './map.js';
import { buildMarkerIcon } from './marker-icons.js';
import { t, getLang } from '../common/i18n.js';
import { escapeHtmlLines, formatLocalDate } from '../common/utils.js';

// 地図データ(mapdata): 緊急ポイント・ルート・スポットを1本の FeatureCollection で受け取り、
// properties.type で振り分けて2つのレイヤー(緊急ポイント / ハイキング)を作る。
let mapdataGeoJSON = null;
// 通行止め・通行困難地点と使用禁止施設(closures)。1本の FeatureCollection に両方が入っており、
// properties.type が facility のものが使用禁止施設、それ以外は通行止め地点
// (施設の導入前に公開したデータには type が無いため、facility 以外はすべて通行止め地点とみなす)
let closureGeoJSON = null;
// 通行止め・使用禁止施設のレイヤーを作った日(端末の現地日付 YYYY-MM-DD)。規制開始日(startDate)を
// 迎えたかの判定に使った日付で、日付が変わっていたらレイヤーを作り直す(refreshClosureOverlayIfDateChanged)
let closureLayerDate = '';

// マーカーの設定の種別(config.js の MARKER_TYPES の key)ごとのスタイル。未設定は null
const styles = {
  emergency: null,
  hikingRoute: null,
  spot: null,
  closureClosed: null,
  closureDifficult: null,
  facilityProhibited: null
};

// 通行止め・通行困難地点は kind でスタイルを分ける: closed(通行止め)=赤の通行止め(歩行者通行止め風) /
// difficult(通行困難)=黄色の警戒。色・形状は固定で、サイズのみマーカー設定で変更可能。
const CLOSURE_FALLBACK_STYLES = {
  closed: { color: '#DC2626', shape: 'noThoroughfare', size: 20 },
  difficult: { color: '#FACC15', shape: 'warning', size: 20 }
};
// kind → ポップアップ表示名の翻訳キー(表示名は i18n.js の辞書で管理)
const CLOSURE_KIND_KEYS = { closed: 'closure.kindClosed', difficult: 'closure.kindDifficult' };
// 理由(reason)の値 → 翻訳キー。値は MapEditor の登録理由の選択肢(工事・倒木・落石・その他)。
// この表に無い値(選択肢の導入前のデータなど)は配信データのまま出す
const CLOSURE_REASON_KEYS = {
  '工事': 'closure.reasonConstruction',
  '倒木': 'closure.reasonFallenTree',
  '落石': 'closure.reasonRockfall',
  'その他': 'closure.reasonOther'
};

// 使用禁止施設は kind でスタイルを分ける(MapPublisher・MapEditor の施設マーカーと同じ):
// prohibited(使用禁止)=黄に黒の鍵 / other(その他)=橙に白の「!」。どちらも角の丸い正方形。
// 色・形状は固定で、サイズのみマーカー設定の「使用禁止施設」の行で変更可能。
// その他は当面運用しないためマーカー設定に行が無い(2026-12-21〜)。誤って公開されたときに気づけるよう地図には描き、
// 大きさは「使用禁止施設」の行に合わせる(facilityOtherStyle)
const FACILITY_FALLBACK_STYLES = {
  prohibited: { color: '#FACC15', shape: 'facilityLock', size: 20 },
  other: { color: '#EA580C', shape: 'facilityExclamation', size: 20 }
};
// 使用禁止施設(その他)のスタイル: 色・形状は固定、サイズは「使用禁止施設」の設定と同じ
function facilityOtherStyle() {
  const size = (styles.facilityProhibited || FACILITY_FALLBACK_STYLES.prohibited).size;
  return { ...FACILITY_FALLBACK_STYLES.other, size };
}
// kind → ポップアップ表示名の翻訳キー
const FACILITY_KIND_KEYS = { prohibited: 'facility.kindProhibited', other: 'facility.kindOther' };
// 施設はスポットの位置に置かれるため、スポットより上に描く。Leaflet のマーカーは画面の上下位置で
// 重なり順が決まり、同じ位置では後から地図に加えた方が上になる(地図データの更新でハイキングの
// レイヤーを作り直すと、スポットが施設の上に来てしまう)。施設とスポットの座標は出力時の丸めで
// 1m 未満ずれることがある(最大ズーム z18 で 2px ほど)ため、その分より大きく上げる。
// 他のマーカーとの重なり順は、施設のすぐ下(この px 以内)にあるものと入れ替わるだけ
const FACILITY_Z_OFFSET = 10;

// 3つのレイヤー。data は描くデータ(無ければレイヤーを作らない)、build はレイヤーを作る関数。
// 並びは表示する順(後から加えたものほど上に描かれる)
const overlays = {
  emergency: { layer: null, data: () => mapdataGeoJSON, build: buildEmergencyLayer },
  hiking: { layer: null, data: () => mapdataGeoJSON, build: buildHikingLayer },
  closure: { layer: null, data: () => closureGeoJSON, build: buildClosureLayer }
};
// マーカーの設定の種別 → そのスタイルで描くレイヤー
const OVERLAY_OF_STYLE = {
  emergency: 'emergency',
  hikingRoute: 'hiking',
  spot: 'hiking',
  closureClosed: 'closure',
  closureDifficult: 'closure',
  facilityProhibited: 'closure'
};

// ===== データ・スタイル・表示の切替 =====
// 地図データを差し替える(キャッシュからの初期描画・公開データ更新時の再描画で共通)。
// 表示中だった場合は差し替え後も表示を維持する。null で非表示・破棄。
export function setMapdataGeoJSON(geojson) {
  mapdataGeoJSON = geojson;
  rebuildOverlay('emergency');
  rebuildOverlay('hiking');
}

// 通行止め・通行困難地点と使用禁止施設のデータを差し替える(扱いは setMapdataGeoJSON と同じ)
export function setClosureGeoJSON(geojson) {
  closureGeoJSON = geojson;
  rebuildOverlay('closure');
}

// マーカーの設定の種別 key のスタイルを変え、その種別を描くレイヤーを描き直す(表示中なら即時反映)
export function setOverlayStyle(key, style) {
  if (!(key in styles)) return;
  styles[key] = style;
  rebuildOverlay(OVERLAY_OF_STYLE[key]);
}

// 3つのレイヤーをまとめて表示/非表示にする(ハイキングマップ表示では表示、起動時画面では非表示)。
// 表示するときは、前に作ってから日付が変わっていれば通行止め・使用禁止施設を作り直してから出す
// (開いたままの端末でも、規制開始日を迎えた地点がハイキングマップ表示に入ったときに出るように)
export function setOverlaysVisible(visible) {
  const map = getMap();
  if (!map) return;
  if (visible) refreshClosureOverlayIfDateChanged();
  for (const { layer } of Object.values(overlays)) {
    if (!layer) continue;
    if (visible) layer.addTo(map);
    else map.removeLayer(layer);
  }
}

// レイヤーを作り直す。旧レイヤーが表示中だった場合は差し替え後も表示を維持する。
// データが無ければレイヤーを破棄する(地図の初期化前は何もしない)
function rebuildOverlay(name) {
  const map = getMap();
  if (!map) return;
  const overlay = overlays[name];
  const old = overlay.layer;
  const wasVisible = !!old && map.hasLayer(old);
  if (old) map.removeLayer(old);
  overlay.layer = overlay.data() ? overlay.build() : null;
  if (overlay.layer && wasVisible) overlay.layer.addTo(map);
}

// 読み込んだデータの件数を返す(未読込は null)。表示状態に依らず常に実データの件数。
// ポイント=ポイントGPS(緊急ポイント)、ルート=route、スポット=spot。ルート中間点は数えない。
export function getFeatureCounts() {
  if (!mapdataGeoJSON) return { points: null, routes: null, spots: null };
  const countByType = (type) => mapdataGeoJSON.features.filter((f) => f.properties?.type === type).length;
  return {
    points: countByType('ポイントGPS'),
    routes: countByType('route'),
    spots: countByType('spot')
  };
}

// 場所を検索(place-search.js)の対象にする地図データ: 緊急ポイント・ルート・スポット(通行止めは含めない)。
// 各要素は { type: 'point' | 'route' | 'spot', id, name, englishName, latlngs: [[lat, lng], ...] }。
// id は緊急ポイントだけに入れる(ルート・スポットの id は検索の対象にしない)。latlngs はポイント・スポットが1点、
// ルートは地図に描く線と同じ(開始・終了ポイントまで伸ばした線)。地図データが無ければ空の配列
export function getSearchablePlaces() {
  if (!mapdataGeoJSON) return [];
  const TYPES = { 'ポイントGPS': 'point', route: 'route', spot: 'spot' };
  const places = [];
  for (const f of expandRouteFeatures(mapdataGeoJSON).features) {
    const p = f.properties || {};
    const type = TYPES[p.type];
    const g = f.geometry;
    if (!type || !g) continue;
    let latlngs;
    if (g.type === 'Point') latlngs = [[g.coordinates[1], g.coordinates[0]]];
    else if (g.type === 'LineString') latlngs = g.coordinates.map((c) => [c[1], c[0]]);
    else continue;
    places.push({
      type,
      id: type === 'point' ? String(p.id ?? '') : '',
      name: p.name || '',
      englishName: p.englishName || '',
      latlngs
    });
  }
  return places;
}

// 地図データ(通行止め地点・使用禁止施設を含む)の名称を、表示言語の名前(primary)と、
// もう一方の言語の名前(secondary)に分けて返す。
// 日本語表示では名称(name)が primary・英語名(englishName)が secondary、英語表示ではその逆。
// 表示言語の名前が無ければ、もう一方の名前を primary にする(secondary は無し)。
// secondary は、無い・空・primary と同じ文字のときは空文字。どちらも無ければ両方とも空文字
function featureNames(p) {
  const names = { ja: String(p.name ?? '').trim(), en: String(p.englishName ?? '').trim() };
  const lang = getLang();
  const other = lang === 'en' ? 'ja' : 'en';
  const primary = names[lang] || names[other];
  const secondary = names[lang] && names[other] !== primary ? names[other] : '';
  return { primary, secondary };
}

// 地図データ(緊急ポイント・ルート・スポット)のポップアップの中身。通行止め地点・使用禁止施設の
// 名称の行にも使う(closureNameHtml)。
// title(緊急ポイントの ID・ルートの区間表記)があれば1行目に太字で出し、その下に表示言語の名前を出す。
// title が無ければ(スポット・通行止め地点・施設)表示言語の名前を1行目に太字で出す。
// もう一方の言語の名前があれば、その下の行に小さく出す(.popup-name-alt)。
// 値に改行があれば、ポップアップでもそこで改行する(escapeHtmlLines)
function featurePopupHtml(p, title = '') {
  const { primary, secondary } = featureNames(p);
  const lines = [];
  if (title) {
    lines.push(`<strong>${escapeHtmlLines(title)}</strong>`);
    if (primary) lines.push(escapeHtmlLines(primary));
  } else if (primary) {
    lines.push(`<strong>${escapeHtmlLines(primary)}</strong>`);
  }
  if (secondary) lines.push(`<span class="popup-name-alt">${escapeHtmlLines(secondary)}</span>`);
  return lines.join('<br>');
}

function createPointMarker(latlng, style, className = 'custom-marker', zIndexOffset = 0) {
  return L.marker(latlng, { icon: buildMarkerIcon(style, { className }), zIndexOffset });
}

// ===== 緊急ポイント =====
function buildEmergencyLayer() {
  return L.geoJSON(mapdataGeoJSON, {
    // 同じデータに含まれる route・spot は別レイヤーが描画するため除外する
    filter: (feature) => feature.properties?.type === 'ポイントGPS',
    pointToLayer: (feature, latlng) => createPointMarker(latlng, styles.emergency),
    // ポップアップ: 1行目に ID(太字)、2行目に表示言語の名前、3行目にもう一方の言語の名前(あれば)
    onEachFeature: (feature, layer) => {
      const p = feature.properties || {};
      layer.bindPopup(featurePopupHtml(p, String(p.id ?? '')));
    }
  });
}

// ===== 通行止め・通行困難地点と使用禁止施設 =====
// 使用禁止施設の Feature か(published-data.js の件数でも使う)
export function isFacilityFeature(feature) {
  return feature?.properties?.type === 'facility';
}

// 規制が始まっているか(規制開始日 startDate が無い、または today 以前なら true)。
// 規制開始日が未来の地点・施設は、その日になるまで地図に描かない(運用側が規制の始まる前から公開しておけるように)。
// 日付は端末の現地日付と YYYY-MM-DD どうしの文字列で比べる。形式の違う値は判定できないため描く
// (安全情報なので、出し損ねるより早めに出す方に倒す。公開API も YYYY-MM-DD 以外は受け付けない)
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
function hasRestrictionStarted(feature, today) {
  const start = feature.properties?.startDate;
  if (typeof start !== 'string' || !DATE_PATTERN.test(start)) return true;
  return start <= today;
}

// 前にレイヤーを作ってから日付が変わっていたら、通行止め・使用禁止施設のレイヤーを作り直す
// (規制開始日を迎えた地点・施設を出すため)。表示中かどうかは作り直した後も保つ
function refreshClosureOverlayIfDateChanged() {
  if (!closureGeoJSON || closureLayerDate === formatLocalDate(Date.now(), '-')) return;
  rebuildOverlay('closure');
}

// アプリを開いたまま日付をまたいでも、前面に戻ったとき(ホーム画面から開き直したときなど)に
// 規制開始日を迎えた地点・施設が出るようにする
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshClosureOverlayIfDateChanged();
});

function buildClosureLayer() {
  const today = formatLocalDate(Date.now(), '-');
  closureLayerDate = today;
  return L.geoJSON(closureGeoJSON, {
    // 点以外と、規制開始日を迎えていない地点・施設は描かない
    filter: (feature) => feature.geometry?.type === 'Point' && hasRestrictionStarted(feature, today),
    pointToLayer: (feature, latlng) => {
      if (isFacilityFeature(feature)) {
        // kind が other 以外(prohibited・不明)は使用禁止のスタイルで描く
        // (MapPublisher・MapEditor と同じく、不正な kind は既定の使用禁止とみなす)
        const style = feature.properties.kind === 'other'
          ? facilityOtherStyle()
          : (styles.facilityProhibited || FACILITY_FALLBACK_STYLES.prohibited);
        return createPointMarker(latlng, style, 'custom-marker closure-marker', FACILITY_Z_OFFSET);
      }
      // kind が difficult 以外(closed・不明)は通行止めスタイルで描画する
      const style = feature.properties?.kind === 'difficult'
        ? (styles.closureDifficult || CLOSURE_FALLBACK_STYLES.difficult)
        : (styles.closureClosed || CLOSURE_FALLBACK_STYLES.closed);
      return createPointMarker(latlng, style, 'custom-marker closure-marker');
    },
    onEachFeature: (feature, layer) => {
      // 解除予定日の経過判定を開いた時点の日付で行うため、内容は開くたびに組み立てる
      const p = feature.properties || {};
      layer.bindPopup(() => (isFacilityFeature(feature) ? facilityPopupHtml(p) : closurePopupHtml(p)));
    }
  });
}

// 通行止め地点・使用禁止施設のポップアップの名称の行(地図データのポップアップと同じ出し方)。
// 表示言語の名前を太字で出し、もう一方の言語の名前があれば下の行に小さく添える。
// 英語名(englishName)が無ければ English でも日本語の名称を出す。名称がどちらも無ければ id を出す
function closureNameHtml(p) {
  return featurePopupHtml(p) || `<strong>${escapeHtmlLines(String(p.id ?? ''))}</strong>`;
}

// 値に改行があれば、ポップアップでもそこで改行する(escapeHtmlLines)
function closurePopupHtml(p) {
  const kind = CLOSURE_KIND_KEYS[p.kind] ? t(CLOSURE_KIND_KEYS[p.kind]) : (p.kind || '');
  const lines = [closureNameHtml(p)];
  if (kind) lines.push(escapeHtmlLines(kind));
  if (p.reason) {
    const reason = CLOSURE_REASON_KEYS[p.reason] ? t(CLOSURE_REASON_KEYS[p.reason]) : p.reason;
    lines.push(t('closure.popupReason', { reason: escapeHtmlLines(reason) }));
  }
  pushReopenAndRest(lines, p);
  return lines.join('<br>');
}

// 使用禁止施設のポップアップ。名称(スポットと同じ)の下に「使用禁止施設: 区分」を出し、
// 通行止め地点と並んでいても施設だと見分けられるようにする(MapPublisher のポップアップと同じ項目)
function facilityPopupHtml(p) {
  const kind = t(FACILITY_KIND_KEYS[p.kind] || FACILITY_KIND_KEYS.prohibited);
  const lines = [closureNameHtml(p)];
  lines.push(t('facility.popupKind', { kind }));
  pushReopenAndRest(lines, p);
  return lines.join('<br>');
}

// ポップアップの解除予定日・備考・更新日の行(通行止め地点と使用禁止施設で共通)。
// 解除予定日(YYYY-MM-DD)は値があるときのみ。予定日を過ぎても地点は消さず
// (解除の確認は運用側が行う)、過ぎている旨を添える。端末の現地日付(YYYY-MM-DD)と文字列で比べる
function pushReopenAndRest(lines, p) {
  if (p.reopenDate) {
    let reopen = t('closure.popupReopen', { date: escapeHtmlLines(p.reopenDate) });
    if (p.reopenDate < formatLocalDate(Date.now(), '-')) reopen += t('closure.popupReopenPassed');
    lines.push(reopen);
  }
  if (p.note) lines.push(escapeHtmlLines(p.note));
  if (p.updatedAt) lines.push(t('closure.popupUpdated', { date: escapeHtmlLines(p.updatedAt) }));
}

// ===== ハイキング(ルート+スポット) =====
function sameCoord(a, b) {
  return !!a && !!b && a[0] === b[0] && a[1] === b[1];
}

// ルート線の表示用コピーを作る(元データは変更しない)。
// 配信データの LineString は中間点のみのため、開始ポイント・終了ポイントの座標
// (startPointGPS / endPointGPS。null は補わない)をつないで端点まで伸ばす。
// 中間点と同じ座標の端点は重ねない。線にならない(2点未満の)ルートは描かない。
function expandRouteFeatures(gj) {
  if (!gj) return gj;
  const features = gj.features.flatMap((f) => {
    const p = f.properties;
    if (p?.type !== 'route' || f.geometry?.type !== 'LineString') return [f];
    const mid = f.geometry.coordinates;
    if (mid.length === 0) return [];
    const start = p.startPointGPS;
    const end = p.endPointGPS;
    const coords = [
      ...(start && !sameCoord(start, mid[0]) ? [start] : []),
      ...mid,
      ...(end && !sameCoord(end, mid[mid.length - 1]) ? [end] : [])
    ];
    if (coords.length < 2) return [];
    return [{ ...f, geometry: { ...f.geometry, coordinates: coords } }];
  });
  return { ...gj, features };
}

// ルートの id(`route_<開始>_to_<終了>`)を「開始 〜 終了」の区間表記にする。
// 想定外の書式なら id をそのまま返す。
function routeSectionLabel(id) {
  const m = /^route_(.+?)_to_(.+)$/.exec(String(id ?? ''));
  return m ? `${m[1]} 〜 ${m[2]}` : String(id ?? '');
}

function buildHikingLayer() {
  // ルートに開始/終了ポイントを補ったコピーを描画する
  const data = expandRouteFeatures(mapdataGeoJSON);
  return L.geoJSON(data, {
    // 描画するのは route(線)と spot(点)のみ。緊急ポイント('ポイントGPS')は
    // 緊急ポイントレイヤーが描画するため除外する(二重描画とスポット色の巻き込みを防ぐ)。
    filter: (feature) =>
      feature.properties?.type === 'route' || feature.properties?.type === 'spot',
    style: () => ({
      color: styles.hikingRoute?.color || '#ea580c',
      weight: styles.hikingRoute?.size || 3,
      opacity: 0.85
    }),
    pointToLayer: (feature, latlng) => createPointMarker(latlng, styles.spot),
    // ポップアップは「スポット」と「ルート(端点まで伸ばした線全体)」に付ける。
    // 配信データのスポットは名称(と英語名)・座標だけを持つ(id は編集用のため公開されない)ため、
    // 1行目に表示言語の名前(太字)、その下にもう一方の言語の名前(あれば)を出す。
    // ルートは緊急ポイントの ID と同じ形で、1行目に id から組み立てた区間表記(太字)を必ず出し、
    // その下に表示言語の名前、もう一方の言語の名前を出す(名称は任意のため、無ければ区間表記だけ)。
    // 端点の緊急ポイントと重なる所は、マーカーが上の層にあって勝つ。
    onEachFeature: (feature, layer) => {
      const p = feature.properties || {};
      if (p.type === 'spot') {
        layer.bindPopup(featurePopupHtml(p));
        return;
      }
      if (p.type === 'route') {
        // bindPopup は使わない。押した位置の近くにポイントがあればそちらを開くため(→ openRouteOrNearbyPoint)
        const html = featurePopupHtml(p, routeSectionLabel(p.id));
        layer.on('click', (e) => openRouteOrNearbyPoint(e, html));
      }
    }
  });
}

// ===== ルートのタップとポイントの優先 =====
// ルート(線)は Canvas で「太さ/2 + TAP_TOLERANCE」の幅で当たるが、ポイント(divIcon)は
// 見た目の大きさでしか当たらない。そのままではポイントのすぐ外を押すと近くのルートが反応して
// しまうため、ルートが押されたときは、ポイントにもルートと同じ余裕
// (中心から アイコンの一辺/2 + TAP_TOLERANCE 以内)で当たっているかを調べ、当たっていれば
// 一番近いポイントのポップアップを優先して開く。当たっていなければルートのポップアップを開く。
// 地図の何も無い所を押したときは対象外(開いているポップアップを閉じる操作のため)。
function openRouteOrNearbyPoint(e, html) {
  // 地図の click(開いたポップアップを閉じる処理)へ伝えない。bindPopup の既定動作と同じ
  L.DomEvent.stop(e);
  const point = findTappedPoint(e.containerPoint);
  if (point) {
    point.openPopup();
    return;
  }
  L.popup().setLatLng(e.latlng).setContent(html).openOn(getMap());
}

// 押した位置(コンテナ座標)に当たっているポイントのうち、一番近いものを返す(無ければ null)。
// 対象はポップアップを持つマーカー(緊急ポイント・スポット・通行止め・通行困難地点・使用禁止施設)で、表示中のレイヤーのみ。
// 同じ距離なら先に調べたレイヤーが勝つため、スポットに重なる使用禁止施設は施設のポップアップが開く
function findTappedPoint(containerPoint) {
  const map = getMap();
  let best = null;
  let bestDist = Infinity;
  for (const group of [overlays.emergency.layer, overlays.closure.layer, overlays.hiking.layer]) {
    if (!group || !map.hasLayer(group)) continue;
    group.eachLayer((layer) => {
      if (!(layer instanceof L.Marker) || !layer.getPopup()) return;
      const iconSize = layer.options.icon?.options?.iconSize?.[0] || 0;
      const dist = map.latLngToContainerPoint(layer.getLatLng()).distanceTo(containerPoint);
      if (dist <= iconSize / 2 + TAP_TOLERANCE && dist < bestDist) {
        best = layer;
        bestDist = dist;
      }
    });
  }
  return best;
}
