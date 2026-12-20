// 表示言語(i18n)モジュール
// 「言語/Language」ドロップダウン(ja=日本語・既定 / en=English)に応じて
// UI文言を切り替える。言語の変更はリロード方式(保存 → location.reload())のため、
// 現在言語はモジュール読込時に1回だけ確定する。
//
// - 静的なHTML文言: index.html の data-i18n / data-i18n-aria / data-i18n-title
//   属性に翻訳キーを書き、起動時に applyStaticTranslations() で一括置換する。
//   日本語(既定)のときは何もしない(HTML の日本語がそのまま表示される)。
// - 動的なJS文言(トースト・confirm・alert 等): 生成箇所で t(key, params) を呼ぶ。
// - 変数埋め込みは {name} 形式(日英で語順が変わるため文字列連結はしない)。
// - 地図データ(geojson)の名称は辞書に持たない。緊急ポイント・ルート・スポットは配信データの
//   英語名(englishName)を使い(ポップアップは表示言語の名前の下にもう一方の言語の名前も出す。
//   map-overlays.js の featureNames)、通行止め等の地点名・理由は日本語のまま。

import { LANGUAGE_KEY } from './config.js';
import { readLocal, writeLocal } from './storage.js';

// 現在言語の読取。'en' 以外はすべて 'ja' に正規化する
export function getLang() {
  return readLocal(LANGUAGE_KEY) === 'en' ? 'en' : 'ja';
}

// 言語の保存(切替の反映は呼び出し側で location.reload() する)
export function setLang(lang) {
  writeLocal(LANGUAGE_KEY, lang);
}

// リロード方式のためセッション中は不変。モジュール読込時に1回だけ確定する
const lang = getLang();

// 日英の文言 { ja, en } から表示言語のものを取り出す。未訳のときは日本語で出す(空欄にはしない)。
// 辞書(t)のほか、faq-text.js・version-history.js のように文言を { ja, en } で持つ所でも使う
export function pickLang(entry) {
  return entry[lang] ?? entry.ja;
}

// ===== 翻訳辞書 =====
// キー命名: <画面/モジュール>.<意味> の2階層。値は { ja, en }。
// markerType.* / markerShape.* は config.js の MARKER_TYPES の key /
// MARKER_SHAPES の value と一致させる(規約で導出するため)。
// 英語の表記ルール(faq-text.js も同じ):
// - 画面上の名前(ボタン・トグル・項目名・見出し・マーカー種別名)は各語の頭を大文字にする
//   (Stop Recording)。a / an / the / and / or / to / of / in / on / for 等の短い語は、
//   先頭以外は小文字のまま(Back to Start Screen)。
// - 文章(メッセージ・確認・説明・注記・状態を表す値・読み上げ専用の aria-label)は
//   文頭だけ大文字にする(Track recording started)。
// - 文中で画面上の名前を引用するときは、画面の表記どおりにする(Turn on "Record Track")。
// - 綴りはアメリカ式(color / centered / meters)。
const DICT = {
  // ----- 共通 -----
  'app.title': { ja: '箕面ハイキング', en: 'Minoh Hiking' },
  'common.close': { ja: '閉じる', en: 'Close' },
  'common.back': { ja: '戻る', en: 'Back' },
  'common.cancel': { ja: 'キャンセル', en: 'Cancel' },
  'common.clear': { ja: 'クリア', en: 'Clear' },
  // 表示設定パネルの「移動経路を記録」「写真を撮影」の右に添える、出力済みかどうか。
  // 経路・写真それぞれ全体で1つ(1本・1枚でも未出力があれば「未出力あり」)
  'common.unexported': { ja: '未出力あり', en: 'Not exported' },
  'common.exported': { ja: '出力済み', en: 'Exported' },
  'common.unknown': { ja: '不明', en: 'Unknown' },

  // ----- ホーム画面 -----
  'home.ariaMainMenu': { ja: 'メインメニュー', en: 'Main menu' },
  'home.showMap': { ja: 'ハイキングマップ表示', en: 'Show Hiking Map' },
  // 起動時画面のボタンは幅を取らないよう短く「QR」とする。
  // QRコードモーダルの見出し(qr.title)は、何を出す画面か分かるよう「QRコード」のまま
  'home.qr': { ja: 'QR', en: 'QR' },
  // 「情報・言語/Info & Language」(起動画面のボタン・情報・言語モーダルの見出し)は日英併記の固定文言のため
  // 翻訳キーを持たない(index.html に直接記述し、言語切替でも変えない)

  // ----- マップ画面 -----
  'map.ariaMap': { ja: '箕面エリア地理院地図', en: 'GSI map of the Minoh area' },
  'map.ariaLayers': { ja: '表示設定', en: 'Display settings' },
  // 表示設定パネル(≡)のトグル。上から、画面に重ねる表示2つ・現在地2つ・移動経路・写真・場所を検索の順
  'map.toggleClock': { ja: '時刻を表示', en: 'Show Clock' },
  'map.toggleZoomLevel': { ja: 'ズームレベルを表示', en: 'Show Zoom Level' },
  'map.toggleCurrentMarker': { ja: '現在地点をマーカー表示', en: 'Show Current Location Marker' },
  // 現在地点表示ボタン(ズームボタンの上)。メニューのトグルとは独立した単発の操作
  'map.showCurrentSpot': { ja: '現在地点表示', en: 'Show Current Location' },
  // 画面右下のズームレベル(z=15.3)のボタンと、押すと左に開くスライドバー(zoom-control.js)。
  // zoomLevel はスライドバーの読み上げ名、zoomSliderOpen / zoomSliderClose はボタンの title
  'map.zoomLevel': { ja: 'ズームレベル', en: 'Zoom Level' },
  'map.zoomSliderOpen': { ja: 'ズームレベル(押すとスライドバーを開きます)', en: 'Zoom level (tap to open the slider)' },
  'map.zoomSliderClose': { ja: 'ズームレベル(押すとスライドバーを閉じます)', en: 'Zoom level (tap to close the slider)' },
  'map.toggleCenterCurrent': { ja: '現在地点は中央に表示', en: 'Keep Current Location Centered' },
  'map.toggleTrackRecording': { ja: '移動経路を記録', en: 'Record Track' },
  'map.togglePhotoCapture': { ja: '写真を撮影', en: 'Take Photos' },
  'map.backToHome': { ja: '起動時の画面に戻る', en: 'Back to Start Screen' },

  // ----- 移動記録 -----
  'track.start': { ja: '記録開始', en: 'Start Recording' },
  'track.stop': { ja: '記録停止', en: 'Stop Recording' },
  'track.export': { ja: '出力', en: 'Export' },
  // 読み込みボタンのラベル。経路(GPX)と写真(KMZ)のどちらの読み込みかをボタンだけで分かるようにする
  'track.importGpx': { ja: 'GPX読み込み', en: 'Import GPX' },
  'photo.importKmz': { ja: 'KMZ読み込み', en: 'Import KMZ' },
  'track.importWhileRecording': {
    ja: '記録中は読み込みできません。記録を停止してください',
    en: 'Cannot import while recording. Stop recording first.'
  },
  // 表示中の経路があるときに、記録開始・読み込みの前に出す選択モーダル
  // (クリア / 追加 / 中止 の3択。見出しとボタン文言は用途で切り替える)
  'track.existingTitleRecord': { ja: '移動記録の開始', en: 'Start Recording' },
  'track.existingTitleImport': { ja: '移動経路の読み込み', en: 'Import Track' },
  'track.existingMessage': {
    ja: '表示中の移動経路が {routes} 本あります。表示中の経路をクリアするか、新しい経路として追加するかを選んでください。',
    en: 'Routes currently on the map: {routes}. Choose whether to clear them, or keep them and add a new route.'
  },
  'track.existingClearRecord': { ja: 'クリアして記録開始', en: 'Clear and Start Recording' },
  'track.existingAppendRecord': { ja: '追加して記録開始', en: 'Add a Route and Start Recording' },
  'track.existingClearImport': { ja: 'クリアして読み込み', en: 'Clear and Import' },
  'track.existingAppendImport': { ja: '追加して読み込み', en: 'Add and Import' },
  'track.importNoPoints': {
    ja: '移動経路が見つかりませんでした(GPXに trkpt がありません)',
    en: 'No track points (trkpt) found in the GPX file'
  },
  'track.importInvalidXml': {
    ja: 'GPXファイルとして解析できません',
    en: 'The file could not be parsed as GPX'
  },
  'track.imported': {
    ja: '{name} を読み込みました({count}地点)',
    en: 'Imported {name} ({count} points)'
  },
  'track.importedMulti': {
    ja: '{name} を読み込みました({routes}経路 / {count}地点)',
    en: 'Imported {name} ({routes} routes / {count} points)'
  },
  // 経路の「GPX読み込み」で KMZ を選んだとき(写真は写真の「KMZ読み込み」から)
  'track.importIsKmz': {
    ja: '写真(KMZ)は「写真を撮影」の「KMZ読み込み」から読み込んでください',
    en: 'Import photos (KMZ) with "Import KMZ" under "Take Photos"'
  },
  'track.importFailed': {
    ja: '読み込みに失敗しました: {message}',
    en: 'Import failed: {message}'
  },
  'track.exportTitle': { ja: '移動経路の出力(GPX)', en: 'Export Track (GPX)' },
  'track.exportFilename': { ja: 'ファイル名', en: 'File Name' },
  'track.nothingToExport': { ja: '出力する移動経路がありません', en: 'No recorded track to export' },
  'track.exportNeedName': {
    ja: 'ファイル名を入力してください',
    en: 'Enter the file name'
  },
  'track.ariaStats': { ja: '移動経路の統計', en: 'Track statistics' },
  'track.statPoints': { ja: '地点数', en: 'Points' },
  'track.statDistance': { ja: '移動距離', en: 'Distance' },
  // 経路が複数あるときだけ、統計行の左とサマリの先頭に付ける経路の番号
  'track.routeIndex': { ja: '経路 {n}', en: 'Route {n}' },
  'track.summary': {
    ja: '記録地点 {points} 点 / 移動距離 {km} km',
    en: 'Points {points} / Distance {km} km'
  },
  'track.started': { ja: '移動記録を開始しました', en: 'Track recording started' },
  'track.finished': { ja: '移動記録を終了しました({summary})', en: 'Track recording finished ({summary})' },
  // 履歴用: どの操作で止まったのかを残す(操作していないのに止まった場合の切り分けに使う)
  'track.finishedBy': {
    ja: '移動記録を終了しました[{by}]({summary})',
    en: 'Track recording finished [{by}] ({summary})'
  },
  'track.stopByButton': { ja: '記録停止ボタン(■)を長押し', en: 'Stop button (■) held' },
  'track.stopByTaps': { ja: '記録停止ボタン(■)を続けてタップ', en: 'Stop button (■) tapped repeatedly' },
  'track.stopByToggle': { ja: '「移動経路を記録」をオフ', en: '"Record Track" switched off' },
  'track.interrupted': {
    ja: '前回の移動記録は停止操作なしで中断されました(アプリの再読み込み・終了など)',
    en: 'The previous track recording ended without a stop action (app reload or exit)'
  },
  'track.nothingToClear': { ja: 'クリアする移動経路がありません', en: 'No recorded track to clear' },
  'track.clearConfirm': {
    ja: '表示中の移動経路をすべてクリアします。よろしいですか?',
    en: 'Clear all tracks currently shown on the map?'
  },
  'track.stopConfirm': {
    ja: '移動経路の記録を停止します。よろしいですか?',
    en: 'Stop recording the track?'
  },
  // 停止の確認(アプリ内のモーダル)。操作が無ければ {sec} 秒で閉じて記録を続ける
  'track.stopTitle': { ja: '移動経路の記録の停止', en: 'Stop Track Recording' },
  'track.stopAutoClose': {
    ja: '操作が無いときは {sec} 秒で閉じ、記録を続けます。',
    en: 'If you do nothing, this closes in {sec} seconds and recording continues.'
  },
  'track.stopOk': { ja: '停止する', en: 'Stop' },
  // 記録停止ボタン(■)を短くタップしたとき(停止は長押しか、続けて複数回のタップ)
  'track.stopHoldHint': {
    ja: '記録を停止するには、■を続けて複数回タップするか、長押ししてください',
    en: 'To stop recording, tap ■ several times in a row, or press and hold it'
  },
  'track.cleared': { ja: '移動経路をクリアしました', en: 'Track cleared' },
  // 起動時に、端末に保存してある前回の移動経路を読み出して表示したときの履歴
  'track.restored': {
    ja: '保存済みの移動経路を表示しました({summary})',
    en: 'Showed the saved track ({summary})'
  },
  'track.wakeLockUnavailable': {
    ja: 'この端末では記録中の画面消灯を止められません。画面が消えると記録が途切れることがあります',
    en: 'This device cannot keep the screen on while recording. Recording may pause when the screen turns off'
  },
  // 未出力の経路があるときの、記録開始・読み込みの選択モーダルとクリアの確認に添える注意
  'track.unexportedWarning': {
    ja: '出力していない移動経路があります。残したい場合は、先に「出力」で GPX ファイルに出力してください。',
    en: 'Some tracks have not been exported. To keep them, first export them as a GPX file with "Export".'
  },
  // 出力済みのときのクリアの確認に添える注意。出力しても保存されたかどうかはアプリに分からない
  // (保存の画面で取りやめても出力済みになる)ため、消す前に保存を確かめてもらう
  'track.exportedCheckNote': {
    ja: '出力した GPX ファイルが保存されていることを、ファイルアプリなどで確かめてからクリアしてください。',
    en: 'Before clearing, check in a Files app or similar that the exported GPX file has been saved.'
  },
  // GPX の出力モーダルに出す、写真の出し忘れの案内(未出力の写真があるときだけ)
  'track.exportPhotoNote': {
    ja: '出力していない写真が {n} 枚あります。写真は「写真を撮影」の「出力」で KMZ ファイルに出力してください。',
    en: '{n} photos have not been exported. Export them as a KMZ file with "Export" under "Take Photos".'
  },

  // ----- 写真(「写真を撮影」。移動経路とは別の機能。camera.js / photos.js / kmz.js) -----
  'photo.take': { ja: '写真を撮る', en: 'Take a Photo' },
  // 写真の名前の既定値(撮影・読み込みの順の通し番号)
  'photo.defaultName': { ja: '写真{n}', en: 'Photo {n}' },
  'photo.locating': { ja: '{name}: 位置を取得しています…', en: '{name}: getting your location…' },
  'photo.saved': { ja: '{name} を保存しました', en: 'Saved {name}' },
  'photo.noPosition': {
    ja: '位置を取得できなかったため、写真を保存しませんでした',
    en: 'The photo was not saved because your location could not be found'
  },
  'photo.saveFailed': { ja: '写真を保存できませんでした: {message}', en: 'Could not save the photo: {message}' },
  // 写真が上限枚数の80%(PHOTO_WARN_RATIO)に達したときの警告(保存の後に、メッセージ履歴とトーストで)
  'photo.nearLimit': {
    ja: '写真が {n} 枚になりました(上限 {max} 枚の {percent}%)。上限に達すると撮影できません。「出力」してから不要な写真を削除するか「クリア」してください',
    en: 'You now have {n} photos ({percent}% of the {max} limit). No more photos can be taken at the limit. "Export" them, then delete unneeded photos or "Clear"'
  },
  'photo.limitReached': {
    ja: '写真は {max} 枚までです。これ以上は撮影できません',
    en: 'Up to {max} photos can be kept. No more photos can be taken'
  },
  'photo.restored': { ja: '保存済みの写真を表示しました({n} 枚)', en: 'Showed the saved photos ({n})' },
  // 「写真を撮影」ON のときの統計(枚数)。経路の統計と同じ形で1行出す
  'photo.ariaStats': { ja: '写真の統計', en: 'Photo statistics' },
  'photo.statCount': { ja: '写真枚数', en: 'Photos' },
  // 枚数の値(経路の移動距離の「0.0 (km)」と同じく単位を括弧で添える。英語は単位なし)
  'photo.statCountValue': { ja: '{n} (枚)', en: '{n}' },
  // 表示中の写真があるときに、その日の最初の撮影・読み込みの前に出す選択モーダル
  // (クリア / 追加 / 中止 の3択。見出しとボタン文言は用途で切り替える)
  'photo.existingTitleShoot': { ja: '写真の撮影', en: 'Take Photos' },
  'photo.existingTitleImport': { ja: '写真の読み込み(KMZ)', en: 'Import Photos (KMZ)' },
  'photo.existingMessage': {
    ja: '表示中の写真が {n} 枚あります。表示中の写真をクリアするか、残したまま追加するかを選んでください。',
    en: 'Photos currently on the map: {n}. Choose whether to clear them, or keep them and add more.'
  },
  'photo.existingClearShoot': { ja: 'クリアして撮影', en: 'Clear and Take Photos' },
  'photo.existingAppendShoot': { ja: '追加して撮影', en: 'Keep and Take Photos' },
  'photo.existingClearImport': { ja: 'クリアして読み込み', en: 'Clear and Import' },
  'photo.existingAppendImport': { ja: '追加して読み込み', en: 'Add and Import' },
  'photo.nothingToClear': { ja: 'クリアする写真がありません', en: 'No photos to clear' },
  'photo.clearConfirm': {
    ja: '表示中の写真({n} 枚)をすべてクリアします。よろしいですか?',
    en: 'Clear all photos ({n}) currently shown on the map?'
  },
  'photo.cleared': { ja: '写真をクリアしました', en: 'Photos cleared' },
  // 写真の表示(地図のカメラの印・写真の一覧・撮影の直後から)の見出し(何枚目/全何枚。撮影・読み込みの順)と、
  // 前後の写真へ移るボタン(< >)
  'photo.viewTitleIndex': { ja: '写真 {n} / {total}', en: 'Photo {n} / {total}' },
  'photo.prev': { ja: '前の写真', en: 'Previous Photo' },
  'photo.next': { ja: '次の写真', en: 'Next Photo' },
  // 写真の拡大表示(写真の表示の画像・右下の虫めがねから開く全画面の表示)
  'photo.zoomOpen': { ja: '写真を拡大して見る', en: 'Enlarge Photo' },
  'photo.zoomAria': { ja: '写真の拡大表示', en: 'Enlarged Photo' },
  'photo.zoomHint': { ja: '2本指で拡大・縮小、ダブルタップで拡大／元に戻す', en: 'Pinch to zoom. Double-tap to zoom in or reset.' },
  'photo.nameLabel': { ja: '名前', en: 'Name' },
  // 写真の表示の、名前の欄の右のごみ箱(表示中の写真を削除する)
  'photo.delete': { ja: '写真を削除', en: 'Delete Photo' },
  'photo.deleteConfirm': {
    ja: '「{name}」を削除します。削除した写真は元に戻せません。よろしいですか?',
    en: 'Delete "{name}"? A deleted photo cannot be restored.'
  },
  'photo.deleted': { ja: '{name} を削除しました', en: 'Deleted {name}' },
  'photo.deleteFailed': { ja: '写真を削除できませんでした: {message}', en: 'Could not delete the photo: {message}' },
  // 写真の表示の「一覧」と、写真の一覧(タイル状に並べ、押すとその写真を表示する)
  'photo.list': { ja: '一覧', en: 'List' },
  // 写真の表示の「追加撮影」(この上にカメラを開いて追加で撮る)。開いている写真の撮り直し(差し替え)ではなく、
  // 写真を足すことがボタンの名前で分かるようにする
  'photo.shoot': { ja: '追加撮影', en: 'Take More' },
  'photo.listTitle': { ja: '写真の一覧({n} 枚)', en: 'Photos ({n})' },
  'photo.takenAt': { ja: '撮影日時: {time}', en: 'Taken: {time}' },
  'photo.takenAtUnknown': { ja: '撮影日時: 不明', en: 'Taken: unknown' },
  // 出力(写真の「出力」から。KMZ だけを出力する)
  'photo.exportTitle': { ja: '写真の出力(KMZ)', en: 'Export Photos (KMZ)' },
  'photo.nothingToExport': { ja: '出力する写真がありません', en: 'No photos to export' },
  'photo.exportNote': {
    ja: '写真はこのアプリの中にだけ保存されています。「写真を撮影」の「クリア」で消えます。希少な動植物や自宅付近の位置情報が含まれる場合は、SNS などへの公開にご注意ください。',
    en: 'Photos are kept only inside this app. "Clear" under "Take Photos" deletes them. If the photos include locations of rare plants or animals, or near your home, take care before sharing them on social media and elsewhere.'
  },
  'photo.exportPreparing': {
    ja: '写真を準備しています。少し待ってから、もう一度押してください',
    en: 'Preparing the photos. Wait a moment and press again'
  },
  'photo.exportFailed': { ja: '写真の出力に失敗しました: {message}', en: 'Photo export failed: {message}' },
  'photo.unexportedWarning': {
    ja: '出力していない写真があります。残したい場合は、先に「出力」で KMZ ファイルに出力してください。',
    en: 'Some photos have not been exported. To keep them, first export them as a KMZ file with "Export".'
  },
  // 出力済みのときのクリアの確認に添える注意(→ track.exportedCheckNote)
  'photo.exportedCheckNote': {
    ja: '出力した KMZ ファイルが保存されていることを、ファイルアプリなどで確かめてからクリアしてください。',
    en: 'Before clearing, check in a Files app or similar that the exported KMZ file has been saved.'
  },
  // 読み込み(写真の「KMZ読み込み」から。KMZ だけを読み込む)
  'photo.importNotKmz': { ja: 'KMZファイルではありません', en: 'The file is not a KMZ file' },
  // 写真の「KMZ読み込み」で KMZ 以外(GPX など)を選んだとき(経路は経路の「GPX読み込み」から)
  'photo.importIsNotKmz': {
    ja: 'KMZファイルではありません。移動経路(GPX)は「移動経路を記録」の「GPX読み込み」から読み込んでください',
    en: 'This is not a KMZ file. Import tracks (GPX) with "Import GPX" under "Record Track"'
  },
  'photo.importNoKml': { ja: 'KMZファイルの中に KML がありません', en: 'No KML found in the KMZ file' },
  'photo.importInvalidKml': {
    ja: 'KMZファイルの KML を解析できません',
    en: 'The KML in the KMZ file could not be parsed'
  },
  'photo.importUnsupported': {
    ja: 'KMZファイルの圧縮形式に対応していません',
    en: 'The compression method of the KMZ file is not supported'
  },
  'photo.importNoPhotos': {
    ja: '写真が見つかりませんでした(位置と画像を持つ地点がありません)',
    en: 'No photos found (no placemarks with both a location and an image)'
  },
  'photo.imported': { ja: '{name} から写真を {n} 枚読み込みました', en: 'Imported photos from {name} ({n})' },
  'photo.importedLimited': {
    ja: '{name} から写真を {n} 枚読み込みました(上限の {max} 枚を超える {skipped} 枚は読み込んでいません)',
    en: 'Imported photos from {name} ({n}; {skipped} not imported: the limit is {max})'
  },

  // ----- アプリ内カメラ(camera.js) -----
  'camera.aria': { ja: 'カメラ', en: 'Camera' },
  'camera.shutter': { ja: '撮影', en: 'Take Photo' },
  'camera.starting': { ja: 'カメラを起動しています…', en: 'Starting the camera…' },
  'camera.denied': {
    ja: 'カメラの使用が許可されていません。ブラウザや端末の設定で、このアプリのカメラの使用を許可してください',
    en: 'Camera access is not allowed. Allow this app to use the camera in your browser or device settings'
  },
  'camera.failed': { ja: 'カメラを起動できませんでした: {message}', en: 'Could not start the camera: {message}' },
  'camera.idleClosed': {
    ja: 'しばらく操作が無かったため、カメラを閉じました',
    en: 'The camera was closed because it was not used for a while'
  },

  // ----- 場所を検索(place-search.js。名称で探した場所への矢印・方角・距離) -----
  // 見出しと、右下の虫眼鏡のボタンの名前(map.js が title・aria-label に入れる)は同じにする
  'explore.title': { ja: '場所を検索', en: 'Find Places' },
  'explore.closeAria': { ja: '「場所を検索」を閉じる', en: 'Close "Find Places"' },
  'explore.inputAria': { ja: '検索する名称', en: 'Name to search for' },
  'explore.placeholder': { ja: '名称・ID で検索', en: 'Search by name or ID' },
  'explore.ariaList': { ja: '検索結果', en: 'Search results' },
  // 結果の下に出す、選んだ場所の履歴(20 件まで)の見出し
  'explore.historyTitle': { ja: '過去に選んだ場所', en: 'Previously Selected' },
  // 履歴が 5 件より多いときに、履歴の下に出すボタン(5 件 ⇔ 全部)
  'explore.historyMore': { ja: 'もっと表示', en: 'Show more' },
  'explore.historyLess': { ja: '少なく表示', en: 'Show less' },
  // 入力欄の下の 1 行。入力前は探せるものの説明、当たらなければその旨、当たれば並びの説明
  'explore.hint': {
    ja: '緊急ポイント(ID・名称)・ルート・スポット・写真の名前の一部で探します。',
    en: 'Type part of a name to search emergency points (also by ID), routes, spots and photos.'
  },
  'explore.noResults': { ja: '見つかりませんでした', en: 'No matches found' },
  'explore.sortedNote': { ja: '現在地から近い順(距離は直線)', en: 'Nearest first (direct distance)' },
  // 当たった件数が一覧の上限(20 件)を超えたとき、一覧の最後に出す
  'explore.more': {
    ja: 'ほかに {n} 件あります。名称を詳しく入力すると絞り込めます。',
    en: '{n} more. Type more of the name to narrow the results.'
  },
  // 結果の種類(一覧の 2 行目)
  'explore.kindPoint': { ja: '緊急ポイント', en: 'Emergency Point' },
  'explore.kindRoute': { ja: 'ルート', en: 'Route' },
  'explore.kindSpot': { ja: 'スポット', en: 'Spot' },
  'explore.kindPhoto': { ja: '写真', en: 'Photo' },
  // 過去に選んだ場所のうち、写真が消えたもの(位置と名前は選んだときのもので出す)。
  // 括弧は半角(全角だと、枠の幅 14rem で「南西 12.3km · 」の後ろに収まらず「…」で切れる)
  'explore.kindPhotoDeleted': { ja: '写真(削除済み)', en: 'Photo (deleted)' },
  // 一覧の各行の方角と距離(約 0m のときは距離だけ)
  'explore.rowInfo': { ja: '{direction} {distance}', en: '{direction} {distance}' },
  // 枠を狭めた状態の、選んだ場所(押すと枠を広げる)の読み上げ。{label} は「E-06 名称」の形
  // (キーの名前は、たたんだ一覧を「バー」と呼んでいた 2026.102 までの名残)
  'explore.barAria': {
    ja: '{label}へ案内中。押すと枠を広げて検索結果の一覧を開きます',
    en: 'Guiding you to {label}. Press to expand and open the search results.'
  },
  // 見出しの、枠を広げる(V)・狭める(^)ボタンの読み上げ・title(状態に合わせて入れ替える)
  'explore.collapse': { ja: '枠を狭める', en: 'Collapse' },
  'explore.expand': { ja: '枠を広げる', en: 'Expand' },
  // 方角と距離の代わりに出す知らせ
  'explore.markerOff': {
    ja: '「現在地点をマーカー表示」がオフのため、現在地を続けて取得できません。≡ のメニューでオンにすると、方角と距離を表示します。',
    en: '"Show Current Location Marker" is off, so your location is not being updated. Turn it on in the ≡ menu to see the direction and distance.'
  },
  'explore.waiting': { ja: '現在地を調べています…', en: 'Finding your location…' },
  // 現在地を取り直しても、待ち時間(config.js の EXPLORE_LOCATE_TIMEOUT_SEC)のうちに届かなかった
  'explore.notFound': { ja: '現在地を取得できませんでした。', en: 'Could not get your location.' },
  'explore.unknown': { ja: '現在地が分かりません。', en: 'Your location is not available.' },
  // 方角と距離。直線距離だと分かる書き方にする(道に沿った距離ではない)。
  // 場所を検索の枠(幅 14rem)でも1行に収まるよう、英語の方位は略号(N・NE…)にし、
  // 「直線で」は短く「(direct)」と書く。約 0m のときは向きが決まらないので方角を出さない(infoNoDirection)
  'explore.info': { ja: '{direction}　直線で約 {distance}', en: '{direction} · {distance} (direct)' },
  'explore.infoNoDirection': { ja: '直線で約 {distance}', en: '{distance} (direct)' },
  'explore.meters': { ja: '{m}m', en: '{m} m' },
  'explore.kilometers': { ja: '{km}km', en: '{km} km' },
  'explore.dirN': { ja: '北', en: 'N' },
  'explore.dirNE': { ja: '北東', en: 'NE' },
  'explore.dirE': { ja: '東', en: 'E' },
  'explore.dirSE': { ja: '南東', en: 'SE' },
  'explore.dirS': { ja: '南', en: 'S' },
  'explore.dirSW': { ja: '南西', en: 'SW' },
  'explore.dirW': { ja: '西', en: 'W' },
  'explore.dirNW': { ja: '北西', en: 'NW' },
  // 撮影地点まで約 30m 以内に入った(案内1回につき1度だけ)。{label} は場所の名前(「E-06 名称」「写真3」の形)
  'explore.arrived': { ja: '近くに着きました（{label}）', en: 'You are near {label}' },

  // ----- 位置情報 -----
  'geo.notSupported': { ja: 'この端末は位置情報に対応していません', en: 'This device does not support geolocation' },
  'geo.fetchFailed': { ja: '位置情報の取得に失敗: {message}', en: 'Failed to get location: {message}' },
  // 現在地マーカー(青丸)のポップアップ。英語はマーカーの設定の「現在地点」(markerType.currentLocation)と同じ
  'geo.currentLocationPopup': { ja: '現在地', en: 'Current Location' },

  // ----- 更新バナー -----
  'banner.tilesUpdated': {
    ja: 'タイル情報が更新されました({version})。新しい範囲のオフライン地図をダウンロードできます。',
    en: 'Map tile data has been updated ({version}). You can download offline maps for the new area.'
  },
  'banner.updateDiff': { ja: '差分のみ更新', en: 'Update Changes Only' },
  'banner.updateAll': { ja: 'すべて更新', en: 'Update All' },
  'banner.later': { ja: '後で', en: 'Later' },
  'banner.ariaClose': { ja: 'バナーを閉じる', en: 'Close banner' },

  // ----- 地図データのダウンロード(モーダル + tiles.js) -----
  // 起動画面のボタンとモーダル見出しで共用する
  'download.title': { ja: '地図データのダウンロード', en: 'Download Map Data' },
  'download.subtitle': {
    ja: '電波が届かない場所でも地図を表示（オフライン対応）できるよう、地図データを端末に保存します。',
    en: 'Saves map data on your device so the map can be shown where there is no signal (offline support).'
  },
  // 説明文の2段落目: ダウンロードの対象の範囲(タイル一覧は箕面ハイキングマップのエリアの分だけ)
  'download.areaNote': {
    ja: 'ダウンロードの対象は、箕面ハイキングマップのエリアに限ります。',
    en: 'Only the Minoh Hiking Map area is downloaded.'
  },
  // バージョン行: ラベルと、状態別の値(未ダウンロード / 最新 / 更新あり)。
  // 「保存済み ⇒ 最新」の形は版番号と矢印だけなので tiles.js 側で組み立てる
  'download.versionLabel': { ja: '端末の地図データ ⇒ 配信中の最新', en: 'On Device ⇒ Latest Available' },
  'download.notDownloaded': { ja: '未ダウンロード', en: 'Not downloaded' },
  'download.versionUpToDate': { ja: '{version}（最新）', en: '{version} (latest)' },
  // サイズ行: サイズはダウンロード対象の総量、更新分はまだ端末に無いタイルの総量。
  // 未ダウンロード(サイズ＝更新分)のときはサイズだけを出す
  'download.size': { ja: 'サイズ：約{size}MB', en: 'Size: approx. {size} MB' },
  'download.sizeWithDelta': {
    ja: 'サイズ：約{size}MB（更新分 約{delta}MB）',
    en: 'Size: approx. {size} MB (update approx. {delta} MB)'
  },
  'download.sizeNoDelta': { ja: 'サイズ：約{size}MB（更新分 なし）', en: 'Size: approx. {size} MB (no update needed)' },
  // Z=18 を含めるトグルがオンのときのサイズ行。( )内はまだ端末に無いタイル、つまり追加でダウンロードする分
  'download.sizeWithAddition': {
    ja: 'サイズ：約{size}MB（追加分 約{delta}MB）',
    en: 'Size: approx. {size} MB (approx. {delta} MB to add)'
  },
  'download.sizeNoAddition': { ja: 'サイズ：約{size}MB（追加分 なし）', en: 'Size: approx. {size} MB (nothing to add)' },
  // Z=18 を含めるトグル(既定オフ)。
  // 「ダウンロード」ボタンを押したときの対象に Z=18 を加えるものなので、「〜をダウンロード」ではなく
  // 「も含める」とする(Z=14〜17 もあわせてダウンロードされることが分かるように)
  'download.includeDetail': { ja: '詳細な地図データ(z=18)も含める', en: 'Include Detailed Map Data (z=18)' },
  'download.startBtn': { ja: 'ダウンロード', en: 'Download' },
  'download.noLayers': { ja: 'マニフェストにレイヤー情報がありません', en: 'The manifest has no layer information' },
  'download.noTargets': { ja: 'ダウンロード対象がありません', en: 'Nothing to download' },
  'download.started': { ja: 'ダウンロード開始: {n} タイル', en: 'Download started: {n} tiles' },
  'download.progress': { ja: 'ダウンロード中... {completed} / {total}', en: 'Downloading... {completed} / {total}' },
  'download.abortedStatus': {
    ja: '中断しました({completed}/{total} 完了, 失敗 {failed})',
    en: 'Interrupted ({completed}/{total} done, {failed} failed)'
  },
  'download.abortedLog': {
    ja: '地図データのダウンロードを中断しました({completed}/{total})',
    en: 'Map data download interrupted ({completed}/{total})'
  },
  'download.doneWithFailures': { ja: '完了(失敗 {failed} 件あり)', en: 'Finished ({failed} failed)' },
  'download.doneWithFailuresLog': {
    ja: '地図データのダウンロード完了(失敗 {failed} 件あり)',
    en: 'Map data download finished ({failed} failed)'
  },
  'download.done': { ja: 'ダウンロード完了', en: 'Download finished' },
  'download.doneLog': { ja: '地図データのダウンロードが完了しました', en: 'Map data download completed' },
  'download.cacheReadFailed': { ja: 'キャッシュ参照失敗: {message}', en: 'Failed to read cache: {message}' },
  'download.upToDate': {
    ja: '追加でダウンロードするタイルはありません。バージョンを更新しました',
    en: 'No additional tiles to download. Version updated'
  },
  'download.upToDateLog': { ja: '地図データは最新の状態です(バージョンを更新)', en: 'Map data is up to date (version updated)' },
  // 差分/全部更新の呼び名({label} に埋め込むため、英語は文中で自然な小文字)
  'download.diffLabel': { ja: '差分更新', en: 'differential update' },
  'download.allLabel': { ja: '全部更新', en: 'full update' },
  'download.updateStarted': { ja: '{label}開始: {n} タイル', en: 'Starting {label}: {n} tiles' },
  'download.updateAbortedLog': {
    ja: '地図データの{label}を中断しました({completed}/{total})',
    en: 'Map data {label} interrupted ({completed}/{total})'
  },
  'download.updateDoneWithFailures': { ja: '{label}完了(失敗 {failed} 件あり)', en: 'Finished {label} ({failed} failed)' },
  'download.updateDoneWithFailuresLog': {
    ja: '地図データの{label}完了(失敗 {failed} 件あり)',
    en: 'Finished map data {label} ({failed} failed)'
  },
  'download.updateDone': { ja: '{label}が完了しました', en: 'Finished {label}' },
  'download.updateDoneLog': { ja: '地図データの{label}が完了しました', en: 'Finished map data {label}' },
  'download.noVersion': {
    ja: 'マニフェストの version が不明なため開始できません',
    en: 'Cannot start: manifest version is unknown'
  },
  'download.offlineWarning': {
    ja: 'ネットワーク切断: ダウンロードが失敗する可能性があります',
    en: 'Network disconnected: the download may fail'
  },
  'download.cannotClearWhileDownloading': { ja: 'ダウンロード中は削除できません', en: 'Cannot clear while downloading' },
  'download.clearConfirm': { ja: 'キャッシュ済みのタイルを全て削除します。よろしいですか?', en: 'Delete all cached tiles?' },
  'download.cleared': { ja: 'キャッシュを削除しました', en: 'Cache cleared' },
  'download.persistGranted': {
    ja: '保存した地図データを、端末の空き容量が少なくなっても消されない設定にしました',
    en: 'Saved map data will now be kept even when device storage runs low'
  },
  'download.clearFailed': { ja: '削除失敗: {message}', en: 'Failed to delete: {message}' },

  // ----- 情報・言語/Info & Language モーダル -----
  // 接頭辞 info. は、「バージョン情報等」モーダルだった頃の名残(キー名は据え置き)。内訳:
  //   notices / faq / messages / ariaClearMessages / noMessages /
  //   about / appName / appNameValue / url / sourceCode / credits / creditsNote / credit*
  //     (クレジットの見出しと役割名は訳す。担当は固有名詞を含むため翻訳対象外で辞書に持たない)
  //     区切りは日本語が全角「：」、英語が半角「:」。URL は語そのものは訳さないが、
  //     区切りを言語に合わせるため辞書に持つ。sourceCode はラベルだけを持ち、値の
  //     「Open Source (GitHub)」は英字だけで日英共通のため辞書に持たない
  //   versionInfo(見出し) / 各 version 系 / データ件数系 … バージョン情報
  'info.versionInfo': { ja: 'バージョン情報', en: 'Version Information' },
  'info.appVersion': { ja: 'アプリバージョン：', en: 'App Version:' },
  'info.mapVersion': { ja: '国土地理院地図タイル：', en: 'GSI Map Tiles:' },
  'info.mapVersionNote': { ja: '（ダウンロード対象の地図指定）', en: '(Map tiles targeted for download)' },
  'info.mapdataVersion': { ja: 'ハイキングマップ：', en: 'Hiking Map:' },
  'info.mapdataVersionNote': { ja: '（緊急ポイント等を含む）', en: '(Includes emergency points, etc.)' },
  // closures には通行止め・通行困難地点と使用禁止施設が入っている
  'info.closuresVersion': { ja: '通行止め・使用禁止施設：', en: 'Closures & Closed Facilities:' },
  'info.ariaDataCounts': { ja: 'データ件数', en: 'Data counts' },
  'info.countPoints': { ja: 'ポイント', en: 'Points' },
  'info.countRoutes': { ja: 'ルート', en: 'Routes' },
  'info.countSpots': { ja: 'スポット', en: 'Spots' },
  'info.countClosures': { ja: '通行止め', en: 'Closures' },
  // 使用禁止施設の件数。幅 360px の画面で表が収まるよう短くする(直上の行が「通行止め・使用禁止施設」)
  'info.countFacilities': { ja: '施設', en: 'Facilities' },
  // バージョン履歴(見出し)。中身の文言は version-history.js
  'info.versionHistory': { ja: 'バージョン履歴', en: 'Version History' },
  'info.messages': { ja: 'メッセージ履歴', en: 'Message History' },
  // ご利用の注意・よくある質問(情報・言語/Info & Language の見出し)。中身の文言は faq-text.js
  'info.notices': { ja: 'ご利用の注意', en: 'Before You Go' },
  'info.faq': { ja: 'よくある質問', en: 'FAQ' },
  'info.ariaClearMessages': { ja: '履歴を消去', en: 'Clear History' },
  'info.noMessages': { ja: '履歴はありません。', en: 'No messages.' },
  'info.about': { ja: 'このアプリについて', en: 'About This App' },
  'info.appName': { ja: 'アプリ名：', en: 'App Name:' },
  'info.appNameValue': { ja: '箕面の森ハイキングマップ', en: 'Minoh Forest Hiking Map' },
  'info.url': { ja: 'URL：', en: 'URL:' },
  'info.sourceCode': { ja: 'ソースコード：', en: 'Source Code:' },
  // クレジット(役割ごとの担当)。担当は固有名詞を含むため訳さず、補足でその旨を断る
  'info.credits': { ja: 'クレジット：', en: 'Credits:' },
  'info.creditsNote': {
    ja: '（各担当は、固有名詞を含むため翻訳対象外）',
    en: '(Names are not translated as they include proper nouns)'
  },
  'info.creditPlanning': { ja: 'アプリの企画・開発：', en: 'Planning & Development:' },
  'info.creditMapData': { ja: 'ハイキングマップ情報：', en: 'Hiking Map Data:' },
  'info.creditOversight': { ja: 'プロジェクト統括：', en: 'Project Oversight:' },
  'info.creditMapSource': { ja: '地図の出典：', en: 'Map Source:' },
  // このアプリについて のリンク(ソースコード / アプリの企画・開発)は外部サイトのため、
  // アプリ内の移動と混同しないよう開く前に全画面の確認画面を出す。
  // {site} は下の externalSite* の文言
  'info.externalTitle': { ja: '外部サイトを開きます', en: 'Opening an External Site' },
  'info.externalMessage': {
    ja: 'このアプリの外にある「{site}」を、別のウインドウで開きます。',
    en: 'You are about to leave this app and open {site} in a new window.'
  },
  'info.externalNote': {
    ja: '開いたウインドウを閉じると、このアプリの画面に戻ります。',
    en: 'Close that window to return to this app.'
  },
  'info.externalOpen': { ja: '開く', en: 'Open' },
  'info.externalSiteGitHub': { ja: 'GitHub のソースコード', en: 'the source code on GitHub' },
  'info.externalSitePortfolio': { ja: '作者の紹介ページ', en: "the developer's profile page" },

  // ----- QRコード(起動画面の「QR」) -----
  'qr.title': { ja: 'QRコード', en: 'QR Code' },
  'qr.subtitle': {
    ja: 'カメラで読み取ると、いま開いているページを表示できます',
    en: 'Scan with a camera to open the page you are viewing'
  },
  'qr.ariaImage': { ja: 'QRコード', en: 'QR code' },
  'qr.failed': { ja: 'QRコードを作成できませんでした', en: 'Failed to create the QR code' },

  // ----- 使い方ガイド(起動画面の「使い方」・初回起動時の自動表示) -----
  // guide.<ページのkey>Title / guide.<ページのkey>Body が1ページ分の文言。
  // key は guide.js の GUIDE_STEPS と一致させる。本文の改行(\n)はそのまま表示される。
  // 本文の {iconClosed} / {iconDifficult} は、地図と同じマーカーの図形に置き換えて表示する(guide.js の GUIDE_ICONS)。
  // 本文は、幅 360px 以上の画面(360×640 など)で吹き出し内のスクロールが出ない長さにする
  // (日英とも。収まらないと本文だけがスクロールし、続きに気づかれにくい)。
  // 余裕が最も少ないのは download・settings・mapMenu(英語)・mapTrack のページ。
  // 起動時画面のページは、説明するボタンの位置で吹き出しに使える高さが変わるため、
  // ボタンの並びを変えたときも測り直すこと
  'guide.title': { ja: '使い方', en: 'How to Use' },
  'guide.prev': { ja: '戻る', en: 'Back' },
  'guide.next': { ja: '次へ', en: 'Next' },
  'guide.finish': { ja: '終わり', en: 'Done' },

  'guide.introTitle': { ja: '箕面ハイキングマップの使い方', en: 'Using the Minoh Hiking Map' },
  'guide.introBody': {
    ja: '箕面エリアの地図に、緊急ポイント・ハイキングルート・スポット・通行止め地点を重ねて表示し、' +
        '現在地の確認と、歩いた経路の記録ができます。\n' +
        '課金なし、広告なし、システムへのデータ送信なしです。\n' +
        '画面の場所をひとつずつ光らせながら、ひと通り見ていきます。',
    en: 'This app shows emergency points, hiking routes, spots and closures on a map of the Minoh area, ' +
        'and lets you check where you are and record the route you walk.\n' +
        'No charges, no ads, and no data sent to any server.\n' +
        'We will go through the screens one place at a time.'
  },

  'guide.showMapTitle': { ja: 'ハイキングマップ表示', en: 'Show Hiking Map' },
  'guide.showMapBody': {
    ja: '地図に緊急ポイント・ハイキングルート・スポット・通行止め地点と、現在地を重ねて表示します。\n' +
        'この案内の後半では、実際にこの画面を開いて説明します。',
    en: 'Shows emergency points, hiking routes, spots, closures and your current location on the map.\n' +
        'The second half of this guide opens that screen and explains it there.'
  },

  'guide.downloadTitle': { ja: '地図データのダウンロード', en: 'Download Map Data' },
  'guide.downloadBody': {
    ja: '山に入る前に地図データを保存しておくと、電波が届かない場所でも地図を表示できます。\n' +
        '保存するのは通常Z=14〜17(約8.5MB)で、Z=18も含められます。\n' +
        '「クリア」を押すと、ダウンロードした地図データをすべて消します。',
    en: 'Save the map data before heading into the mountains so the map works with no signal.\n' +
        'Z=14-17 is saved by default (about 8.5 MB); Z=18 can be included.\n' +
        'Press "Clear" to delete all downloaded map data.'
  },

  'guide.settingsTitle': { ja: '情報・言語/Info & Language', en: 'Info & Language' },
  'guide.settingsBody': {
    ja: 'ご利用の注意やバージョン情報などのアプリの情報と、言語の設定をまとめています。\n' +
        '「ご利用の注意」は、山に入る前にお読みください。\n' +
        'ボタン名が日英併記なのは、英語表示のままでも日本語に戻せるようにするためです。',
    en: 'Notes before you go, the FAQ, version information and other details about the app, plus the language setting.\n' +
        'Please read "Before You Go" before you set off.\n' +
        'The label is in both Japanese and English so you can always switch the language here.'
  },

  'guide.howToTitle': { ja: '使い方', en: 'How to Use' },
  'guide.howToBody': {
    ja: 'この案内は、いつでも「使い方」から見直せます。\n' +
        '「次へ」を押すと、ハイキングマップ表示に移って案内を続けます。',
    en: 'You can reopen this guide at any time from "How to Use".\n' +
        'Press "Next" to move on to the hiking map and continue the guide.'
  },

  'guide.mapOverlayTitle': { ja: '地図に表示される情報', en: 'What the Map Shows' },
  'guide.mapOverlayBody': {
    ja: '緊急ポイント・ハイキングルート・スポット・通行止め地点は常に表示されます(切り替えスイッチはありません)。\n' +
        'マーカーや線をタップすると、緊急ポイント番号・スポット名・通行止めの理由などが吹き出しで出ます。\n' +
        '赤い輪と斜線に歩く人({iconClosed})が通行止め、黄色のひし形に「!」({iconDifficult})が通行困難地点です。',
    en: 'Emergency points, hiking routes, spots and closures are always shown (there is no switch to hide them).\n' +
        'Tap a marker or a line to see the emergency point number, the spot name, the reason for a closure and so on in a popup.\n' +
        'A walking person in a red circle with a slash ({iconClosed}) shows a closed point, and a yellow diamond with "!" ({iconDifficult}) shows a point that is difficult to pass.'
  },

  'guide.mapControlsTitle': { ja: '画面の右下', en: 'The Bottom Right of the Screen' },
  'guide.mapControlsBody': {
    ja: '下から順に、国土地理院のクレジット・縮尺・ズームレベル・ズーム(＋/−)・現在地点表示ボタン・虫眼鏡のボタン(場所を検索。次のページ)です。\n' +
        'ズームレベルを押すと、左にスライドバーが開き、ズームを細かく変えられます。\n' +
        '現在地点表示ボタンを押すと、現在地が画面の中央に来るように地図が動き、薄い青色の円が3秒かけて小さくなって消えます。\n' +
        '初めて使うときは位置情報の利用許可を聞かれます。「許可」を選んでください。',
    en: 'From the bottom up: the GSI credit, the scale bar, the zoom level, the zoom buttons (+/−), the show-current-location button and the magnifier (Find Places).\n' +
        'Tap the zoom level to open a slider on its left for fine zoom control.\n' +
        'Pressing the show-current-location button centers the map on you, and a pale blue circle shrinks over three seconds and disappears.\n' +
        'The first time, you will be asked to allow access to your location. Please choose "Allow".'
  },

  // 場所を検索の案内は、入口の虫眼鏡のボタンが右下にあるため、右下の案内(mapControls)の次に置く
  'guide.mapExploreTitle': { ja: '場所を検索', en: 'Find Places' },
  'guide.mapExploreBody': {
    ja: '右下の虫眼鏡のボタン(現在地点表示ボタンの上)を押して名称の一部(緊急ポイントは ID も)を入力すると、緊急ポイント・ルート・スポット・写真から探し、近い順に並べます。\n' +
        '選ぶと、その場所までの方角と直線距離を、現在地からの矢印で示します(「現在地点をマーカー表示」をオンにしておきます)。',
    en: 'Press the magnifier button at the bottom right (above the show-current-location button) and type part of a name (or an emergency point ID) to find emergency points, routes, spots and photos, nearest first.\n' +
        'Choose one and an arrow from your location shows the direction and straight-line distance (keep "Show Current Location Marker" on).'
  },

  // 表示設定パネル(≡)の案内は、パネルに並ぶ順(時刻 → ズームレベル・現在地 → 記録・写真)に置く
  'guide.mapMenuTitle': { ja: 'メニュー(≡)と時刻の表示', en: 'The Menu (≡) and the Clock' },
  'guide.mapMenuBody': {
    ja: '右上のメニューボタン(≡)で表示設定パネルを開きます(地図をタップすると閉じます)。\n' +
        '「時刻を表示」をオンにすると、メニューボタンの左に現在の時刻が出ます(初期設定はオン)。',
    en: 'The menu button (≡) at the top right opens the display settings panel (tap the map to close it).\n' +
        '"Show Clock" shows the current time left of the menu button (on by default).'
  },

  'guide.mapLocationTitle': { ja: 'ズームレベルと現在地の表示', en: 'Zoom Level and Your Location' },
  'guide.mapLocationBody': {
    ja: '「ズームレベルを表示」で画面の右下にズームレベルを、「現在地点をマーカー表示」で現在地に青い丸を出します。\n' +
        '「現在地点は中央に表示」で地図が現在地に追従します(動かしても5秒間操作しなければ戻ります)。自由に見たいときはオフにします。',
    en: '"Show Zoom Level" shows the zoom level at the bottom right, and "Show Current Location Marker" shows your blue dot.\n' +
        '"Keep Current Location Centered" makes the map follow you (it returns after 5 seconds without touching). Turn it off to pan freely.'
  },

  'guide.mapTrackTitle': { ja: '移動経路の記録と写真', en: 'Recording Your Track and Photos' },
  'guide.mapTrackBody': {
    ja: '「移動経路を記録」をオンにすると≡の左に▶が、「写真を撮影」をオンにするとその左にカメラが出ます。\n' +
        '▶で記録を始め、■を続けて複数回タップするか長押しで止めます(起動時画面でも続きます)。読み込み等は経路と写真で別々です。',
    en: 'Turn on "Record Track" for ▶ left of ≡, and "Take Photos" for the camera left of it.\n' +
        'Press ▶ to record; tap ■ several times in a row, or press and hold it, to stop (recording continues on the start screen). Tracks (GPX) and photos (KMZ) each have their own Import, Export and Clear.'
  },

  'guide.mapFinishTitle': { ja: 'マーカーの設定と、画面の戻り方', en: 'Marker Settings and Going Back' },
  'guide.mapFinishBody': {
    ja: '「マーカーの設定」では、地図の目印の色・形・大きさを種類ごとに変えられます。\n' +
        '「起動時の画面に戻る」で最初の画面に戻ります。\n' +
        '「次へ」を押すと、起動時画面に戻って最後のご案内をします。',
    en: 'In "Marker Settings" you can change the color, shape and size of each kind of marker on the map.\n' +
        '"Back to Start Screen" returns you to the first screen.\n' +
        'Press "Next" to return to the start screen for the last page.'
  },

  // 案内の最後のページ(起動時画面に戻して説明する)
  'guide.qrTitle': { ja: 'QR', en: 'QR' },
  'guide.qrBody': {
    ja: 'いま開いているページのQRコードを表示します。別の端末のカメラで読み取ると、同じアプリをすぐ開けます。\n' +
        '案内は以上です。この案内は、いつでも「使い方」から見直せます。',
    en: 'Shows a QR code for the page you are on. Scan it with another device with a camera to open the same app right away.\n' +
        'That is the whole tour. You can reopen this guide at any time from "How to Use".'
  },

  'messages.clearConfirm': { ja: 'メッセージ履歴を全て削除します。よろしいですか?', en: 'Delete all message history?' },
  'startup.versionCheck': {
    ja: '起動時のバージョン確認: 地図 {map} / アプリ {app}',
    en: 'Startup version check: map {map} / app {app}'
  },

  // ----- アプリ・地図タイルの更新確認(update.js) -----
  'update.appConfirm': {
    ja: '新しいバージョンのアプリが利用可能です。\n現在: {cached}\n最新: {latest}\n\n' +
        'アプリを再読み込みして、最新の状態に更新しますか？\n' +
        'アプリには更新された、ハイキングルートを含みます。\n' +
        'ダウンロードした地図タイルは更新されません。',
    en: 'A new version of the app is available.\nCurrent: {cached}\nLatest: {latest}\n\n' +
        'Reload the app to update to the latest version?\n' +
        'The update includes revised hiking routes.\n' +
        'Downloaded map tiles will not be affected.'
  },
  // 開いている間にブラウザが新しい版を受け取ったとき(画面は古いまま。再読み込みで切り替わる)
  'update.appReplaced': {
    ja: 'アプリの新しいバージョンを受け取りました。起動時画面のボタンをタップすると切り替えられます',
    en: 'A new version of the app has been received. Tap a button on the start screen to switch to it'
  },
  'update.appReloadConfirm': {
    ja: 'アプリの新しいバージョン({latest})を受け取りました。\n\n' +
        '画面を再読み込みして、新しいバージョンに切り替えますか？\n' +
        'ダウンロードした地図タイルは更新されません。',
    en: 'A new version of the app ({latest}) has been received.\n\n' +
        'Reload the screen to switch to the new version?\n' +
        'Downloaded map tiles will not be affected.'
  },
  // 更新版のダウンロード中に全画面オーバーレイへ表示する文言
  'update.downloading': {
    ja: 'アプリの更新版をダウンロードしています。完了までお待ちください。',
    en: 'Downloading the app update. Please wait until it finishes.'
  },
  'update.mapTilesNotice': {
    ja: 'ダウンロード対象の地図タイルが拡張されました。\n現在: {saved}\n最新: {latest}\n\n' +
        '起動時画面の「地図データのダウンロード」から、ダウンロードしてください。\n' +
        'サイズは約8.5MBで、既存分があれば差分のみです。',
    en: 'The map tiles available for download have been expanded.\nCurrent: {saved}\nLatest: {latest}\n\n' +
        'Please download them from "Download Map Data" on the start screen.\n' +
        'The size is about 8.5 MB; if you already have tiles, only the difference is downloaded.'
  },

  // ----- マーカーの設定 -----
  'markerSettings.title': { ja: 'マーカーの設定', en: 'Marker Settings' },
  'markerSettings.reset': { ja: '規定値に戻す', en: 'Reset to Defaults' },
  'markerSettings.resetConfirm': {
    ja: 'マーカーの設定を規定値に戻します。よろしいですか?',
    en: 'Reset marker settings to defaults?'
  },
  'markerSettings.ariaColor': { ja: '{name} 色', en: '{name} color' },
  'markerSettings.ariaShape': { ja: '{name} 形状', en: '{name} shape' },
  'markerSettings.ariaSize': { ja: '{name} サイズ', en: '{name} size' },
  // 変更不可の注記の本文。番号「(*n) 」は marker-settings.js が付ける(日英で書式を揃えるため)
  'markerSettings.noteText1': { ja: '色と形状は変更不可', en: 'Color and shape cannot be changed' },
  'markerSettings.noteText2': { ja: '形状は変更不可', en: 'Shape cannot be changed' },

  // マーカー種別(config.js の MARKER_TYPES の key と一致)
  'markerType.emergency': { ja: '緊急ポイント', en: 'Emergency Point' },
  'markerType.hikingRoute': { ja: 'ハイキングルート', en: 'Hiking Route' },
  'markerType.spot': { ja: 'スポット', en: 'Spot' },
  'markerType.closureClosed': { ja: '通行止め地点', en: 'Closed Point' },
  'markerType.closureDifficult': { ja: '通行困難地点', en: 'Difficult Point' },
  'markerType.facilityProhibited': { ja: '使用禁止施設', en: 'Closed Facility' },
  'markerType.facilityOther': { ja: '使用禁止施設（その他）', en: 'Closed Facility (Other)' },
  'markerType.currentLocation': { ja: '現在地点', en: 'Current Location' },
  'markerType.trackStart': { ja: '移動記録開始点', en: 'Track Start Point' },
  'markerType.trackCurrent': { ja: '移動記録現在地点', en: 'Track Current Point' },
  'markerType.track': { ja: '移動記録経路', en: 'Track Route' },
  'markerType.photo': { ja: '写真撮影地点', en: 'Photo Point' },

  // マーカー形状(config.js の MARKER_SHAPES の value と一致)。
  // line / noThoroughfare / warning / facilityLock / facilityExclamation / camera は形状を変更できない種別の読み上げ用
  'markerShape.circle': { ja: '円', en: 'Circle' },
  'markerShape.square': { ja: '四角', en: 'Square' },
  'markerShape.triangle': { ja: '三角', en: 'Triangle' },
  'markerShape.diamond': { ja: 'ひし形', en: 'Diamond' },
  'markerShape.star': { ja: '星', en: 'Star' },
  'markerShape.line': { ja: '線', en: 'Line' },
  'markerShape.noThoroughfare': { ja: '通行止め', en: 'No Thoroughfare' },
  'markerShape.warning': { ja: '警戒', en: 'Warning' },
  'markerShape.facilityLock': { ja: '鍵', en: 'Lock' },
  'markerShape.facilityExclamation': { ja: '感嘆符', en: 'Exclamation Mark' },
  'markerShape.camera': { ja: 'カメラ', en: 'Camera' },

  // ----- 通行止め・通行困難地点(closures) -----
  // 本アプリは表示専用のため、マップのポップアップで使う文言
  // (kind 表示・理由・解除予定・更新日)のみを持つ。
  // 解除予定・更新日は使用禁止施設のポップアップでも使う
  'closure.kindClosed': { ja: '通行止め', en: 'Closed' },
  'closure.kindDifficult': { ja: '通行困難', en: 'Difficult to pass' },
  'closure.popupReason': { ja: '理由: {reason}', en: 'Reason: {reason}' },
  // 理由(reason)の値。MapEditor の登録理由の選択肢(工事・倒木・落石・その他)と同じ4つ。
  // 値と ja は同じ文字にする(map-overlays.js の CLOSURE_REASON_KEYS が値でキーを引く)
  'closure.reasonConstruction': { ja: '工事', en: 'Construction' },
  'closure.reasonFallenTree': { ja: '倒木', en: 'Fallen tree' },
  'closure.reasonRockfall': { ja: '落石', en: 'Rockfall' },
  'closure.reasonOther': { ja: 'その他', en: 'Other' },
  'closure.popupReopen': { ja: '解除予定: {date}', en: 'Expected to Reopen: {date}' },
  'closure.popupReopenPassed': { ja: '（予定日を過ぎています）', en: ' (date has passed)' },
  'closure.popupUpdated': { ja: '更新日: {date}', en: 'Updated: {date}' },

  // ----- 使用禁止施設(closures に同居する type=facility) -----
  // ポップアップの2行目「使用禁止施設: {区分}」と、区分(kind)の表示名
  'facility.popupKind': { ja: '使用禁止施設: {kind}', en: 'Closed Facility: {kind}' },
  'facility.kindProhibited': { ja: '使用禁止', en: 'Out of use' },
  'facility.kindOther': { ja: 'その他', en: 'Other' }
};

// 翻訳文字列を返す。params は {name} 形式のプレースホルダを置換する。
// キーが無い場合は console.warn してキーをそのまま返す(翻訳漏れの検出用)。
export function t(key, params) {
  const entry = DICT[key];
  if (!entry) {
    console.warn('[i18n] missing key:', key);
    return key;
  }
  let text = pickLang(entry);
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }
  return text;
}

// 静的なHTML文言への一括適用(起動時に1回、init() の冒頭で呼ぶ)。
// 日本語(既定)のときは何もしない = 現行HTMLの表示がそのまま使われる。
export function applyStaticTranslations() {
  if (lang === 'ja') return;
  document.documentElement.lang = lang;
  document.title = t('app.title');
  for (const elem of document.querySelectorAll('[data-i18n]')) {
    elem.textContent = t(elem.dataset.i18n);
  }
  for (const elem of document.querySelectorAll('[data-i18n-aria]')) {
    elem.setAttribute('aria-label', t(elem.dataset.i18nAria));
  }
  for (const elem of document.querySelectorAll('[data-i18n-title]')) {
    elem.setAttribute('title', t(elem.dataset.i18nTitle));
  }
}
