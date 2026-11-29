// 報告書の配置と PDF の作成(仕様 docs/ft-funcspec-found.md の 5.1・5.2)。
// A4 縦のページを 1 枚ずつ画像(canvas)に描き、JPEG にして PDF(ft-pdf.js)に並べる。文字はスマホの日本語の字体で描く。
//
// ページの中身(2026-11-29 に、表の下へ流し込む形から、左右 2 段の形に変えた。利用者の指示):
//   1 ページ目の上部 … 左に案件番号の枠(緑。以前の版の番号の枠)、その右の中央にタイトル。
//                      サブタイトルがあれば、タイトルの下に 2 行目として出す(見出しを高くする)。下に太い線
//   左の段(幅の半分) … 表。対象案件・日時・天気・気温・記入者・場所・通報先・通報手段・通報日時・参加者・
//                      写真(見出しの一覧)・活動内容・連絡の要否・連絡事項 を 1 行ずつ縦に並べる。
//                      連絡事項の枠は、ページの下の余白の線まで伸ばす(中は空白)
//   右の段(幅の半分) … 写真(① から順に。横長は 1 行に 2 枚、縦長は 1 行に 3 枚。各写真の左上に番号を重ねる)
//                      → 地図(写真の撮影地点に番号)
//   収まらない分は次のページへ送る。左右の段はそれぞれ別に送る(長い文は行の途中で、写真は行ごとに。地図は分けない)
//   2 ページ目以降   … 上部に「案件番号　タイトル（続き）　対象案件」
//   どのページも     … 下に「1 / 3」の形のページ番号
// 手書き用の点線の罫線は引かない(2026-11-29 利用者の指示)。
// 段の幅(1/3 → 半分)・写真の並べ方(縦長は 3 枚)・連絡事項の枠を伸ばすこと・ページの余白を狭くすること・
// 写真の番号を写真の左上に重ねることは、同じ日に利用者の指示で変えた。
import { FT_REPORT_TITLE } from './ft-report-data.js';
import { renderReportMap, computeMapView } from './ft-report-map.js';
import { buildImagePdf } from './ft-pdf.js';

// ===== 寸法(A4 を 200dpi 相当で描く) =====
const PAGE_W = 1654;
const PAGE_H = 2339;
const MM = PAGE_W / 210;   // 1mm のピクセル数
const PT = 200 / 72;       // 1pt のピクセル数
// ページの余白(2026-11-29 に、左右 14mm・上 12mm・下 14mm から狭くした。利用者の指示)。
// 下はページ番号を置くので、少し広くしている。印刷機の印刷できない縁(5mm 前後)より狭くしない
const MARGIN_X = Math.round(8 * MM);
const MARGIN_TOP = Math.round(8 * MM);
const MARGIN_BOTTOM = Math.round(10 * MM);
const LEFT = MARGIN_X;
const RIGHT = PAGE_W - MARGIN_X;
const CONTENT_BOTTOM = PAGE_H - MARGIN_BOTTOM;
const CONTENT_W = RIGHT - LEFT;
const JPEG_QUALITY = 0.85;

// 文字(様式は Meiryo UI。無い端末では、その端末の日本語の字体)。
// 様式(Meiryo UI 11pt を 85% で印刷)より、スマホで読みやすいよう少し大きくしている
const FONT_FAMILY = '"Hiragino Kaku Gothic ProN", "Hiragino Sans", "Meiryo UI", Meiryo, "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", sans-serif';
const FONT_PX = Math.round(10.5 * PT);    // 本文・欄の値
const LABEL_PX = Math.round(10 * PT);     // 欄の名前
const SMALL_PX = Math.round(9 * PT);      // 連絡の要否の「通報先」「行政」・ページ番号
const TITLE_PX = Math.round(13 * PT);     // 見出し(タイトル・案件番号)
const SUBTITLE_PX = Math.round(11 * PT);  // 見出しのサブタイトル
const LINE_H = Math.round(FONT_PX * 1.45);

// 色(様式の元の Excel に合わせたもの)
const COLOR_TEXT = '#111';
const COLOR_LINE = '#222';
const COLOR_LABEL_BG = '#eeece1';      // 欄の名前の地(様式の薄いベージュ)
const COLOR_CASE_BG = '#00b050';       // 案件番号の枠(様式の番号の枠の緑)
const COLOR_CONTACT_BG = '#d8e4bc';    // 連絡の要否の「通報先」「行政」の地

// ===== 見出し =====
// 案件番号の枠の幅は、案件番号の長さに合わせて広げる(最小は様式の番号の枠の幅。上限を超えたら字を小さくする)
const CASE_BOX_MIN_W = Math.round(CONTENT_W * 11 / 109.1);
const CASE_BOX_MAX_W = Math.round(CONTENT_W * 0.3);
const CASE_BOX_H = Math.round(11 * MM);
// サブタイトルがあるときの見出しの高さ(案件番号の枠もこの高さにする)。タイトル・サブタイトルの行の中心の位置(見出しの高さに対する割合)
const CASE_BOX_H_WITH_SUB = Math.round(16 * MM);
const TITLE_MID_WITH_SUB = 0.36;
const SUBTITLE_MID = 0.76;
const CASE_PAD_X = 20;
const TITLE_GAP = 20;
const HEADER_BAR_H = 6;
// 1 ページ目の見出しの高さと、その下の中身の始まり(サブタイトルの有無で変わる)
function headerHeight(report) {
  return report.subtitle ? CASE_BOX_H_WITH_SUB : CASE_BOX_H;
}
function firstBodyTop(report) {
  return MARGIN_TOP + headerHeight(report) + 8 + HEADER_BAR_H + 22;
}
// 2 ページ目以降の上部
const CONT_HEADER_H = 64;
const CONT_BODY_TOP = MARGIN_TOP + CONT_HEADER_H + 16;

// ===== 左右の段(半分ずつ) =====
const COL_GAP = 24;
const LEFT_W = Math.round((CONTENT_W - COL_GAP) / 2);
const RIGHT_X = LEFT + LEFT_W + COL_GAP;
const RIGHT_W = RIGHT - RIGHT_X;

// 左の段(表。左に欄の名前、右に値)。欄の名前の幅は、様式の欄の名前の列(A)と同じ
const LABEL_W = CASE_BOX_MIN_W;
const VALUE_X = LEFT + LABEL_W;
const VALUE_W = LEFT_W - LABEL_W;
const CELL_PAD_X = 12;
const CELL_PAD_Y = 8;
const TEXT_W = VALUE_W - CELL_PAD_X * 2;
// 長い文の行をページの境で分けるとき、今のページに最低限残す行数(これより少なければ行ごと次のページへ)
const SPLIT_MIN_LINES = 2;
// 連絡の要否(2 行。選んだ方を丸で囲むので、行を少し高くする)
const CONTACT_LINE_H = Math.round(LINE_H * 1.4);
const RING_PAD_X = 14;     // 丸の横の余白(字の左右)
const OPTION_GAP = 12;     // 「通報先」と「要」「不要」の間

// 右の段(写真 → 地図)
const ITEM_GAP = 20;
const PHOTO_GAP = 20;
// 写真の枠。横長(と正方形)は 1 行に 2 枚(枠の縦横比 4:3)、縦長は 1 行に 3 枚(枠の縦横比 3:4)。
// 1 行の幅を 6 とし、横長は 3、縦長は 2 を使う。① から順に、入るだけ同じ行に並べる
// (横長と縦長が続くときは 1 行に混ざる。例: 横長 1 枚 + 縦長 1 枚)
const ROW_UNITS = 6;
const LANDSCAPE_SLOT = (() => {
  const w = Math.floor((RIGHT_W - PHOTO_GAP) / 2);
  return { units: 3, w, h: Math.round(w * 3 / 4) };
})();
const PORTRAIT_SLOT = (() => {
  const w = Math.floor((RIGHT_W - PHOTO_GAP * 2) / 3);
  return { units: 2, w, h: Math.round(w * 4 / 3) };
})();
// 写真の左上に重ねる番号(白い字に黒い縁取り。2026-11-29 利用者の指示。どの写真の上でも読めるように)
const PHOTO_NO_PX = 40;        // 字の大きさ(約 5mm)
const PHOTO_NO_OUTLINE = 8;    // 縁取りの線の太さ(字の外側に半分ずつ出る)
const PHOTO_NO_INSET = 10;     // 写真の左上の角から字までの間
const MAP_W = RIGHT_W;
const MAP_H = Math.round(RIGHT_W * 2 / 3);   // 地図の縦横比 3:2
const MAP_SCALE = 2;                          // 地図のタイル 1px を 2px で描く(地図の文字を読める大きさにする)

// 行の頭に来ないようにする文字(前の行の末尾にぶら下げる)
const NO_LINE_START = new Set(Array.from('、。，．,.）)」』】〕〉》]}！？!?ー…'));
// 途中で折り返さない英数字の続きを作る文字
const WORD_CHAR = /[0-9A-Za-z:/\-.%]/;

function font(px, bold = false) {
  return `${bold ? 'bold ' : ''}${px}px ${FONT_FAMILY}`;
}

// 文字が幅 maxW に入るまで字を小さくする(minPx まで)。ctx.font をその大きさにして、大きさを返す
function fitFont(ctx, text, maxW, px, { bold = false, minPx = 18 } = {}) {
  ctx.font = font(px, bold);
  while (px > minPx && ctx.measureText(text).width > maxW) {
    px -= 1;
    ctx.font = font(px, bold);
  }
  return px;
}

// 文字を幅 maxW で折り返す(改行はそのまま行の区切り)。空の文字なら空の配列。
// 英数字の続き(10:15・C-20 など)の途中では切らず、その続きの頭から次の行へ送る
// (左の段は幅が狭く、日時の「10:1／5」のような切れ方が目立つため)。続きが 1 行より長ければ途中で切る
function wrapText(ctx, text, maxW) {
  const src = String(text ?? '');
  if (!src) return [];
  const lines = [];
  for (const para of src.split(/\r?\n/)) {
    let line = '';
    for (const ch of Array.from(para)) {
      const next = line + ch;
      if (line && !NO_LINE_START.has(ch) && ctx.measureText(next).width > maxW) {
        if (WORD_CHAR.test(ch)) {
          const chars = Array.from(line);
          let k = chars.length;
          while (k > 0 && WORD_CHAR.test(chars[k - 1])) k--;
          const head = chars.slice(0, k).join('').replace(/\s+$/, '');
          if (head) {
            lines.push(head);
            line = chars.slice(k).join('') + ch;
            continue;
          }
        }
        lines.push(line);
        line = /\s/.test(ch) ? '' : ch;   // 折り返す所の空白は次の行の頭に残さない
      } else {
        line = next;
      }
    }
    lines.push(line);
  }
  return lines;
}

// 地図のズーム(入力の画面で、縮尺が小さすぎるときの注意に使う。仕様 4.5)
export function estimateReportMapZoom(latLngs) {
  return computeMapView(latLngs, MAP_W / MAP_SCALE, MAP_H / MAP_SCALE).zoom;
}

// ===== 左の段(表) =====
// 行の並び。multi の行(長くなる文)は、ページの境で行の途中から次のページへ送る。
// 写真の行は、写真の見出し(①しらみ地蔵～C20)を 1 枚ずつ 1 行に出す。見出しが 1 つも無ければ番号だけを並べる
function leftRows(r) {
  const photos = r.photos.some((p) => p.caption)
    ? r.photos.map((p) => p.heading).join('\n')
    : r.photos.map((p) => p.label).join('　');
  return [
    { label: '対象案件', text: r.subject },
    { label: '日　時', text: r.date },
    { label: '天気', text: r.weather },
    { label: '気温', text: r.temperature },
    { label: '記入者', text: r.writer },
    { label: '場所', text: r.place },
    { label: '通報先', text: r.reportTo },
    { label: '通報手段', text: r.reportMeans },
    { label: '通報日時', text: r.reportDate },
    { label: '参加者', text: r.participants },
    { label: '写真', text: photos, multi: true },
    { label: '活動内容', text: r.body, multi: true },
    { label: '連絡の要否', contact: true },
    { label: '連絡事項', text: r.notes, multi: true }
  ];
}

// 文の行の高さ(空でも 1 行分)
function textRowH(lineCount) {
  return Math.max(1, lineCount) * LINE_H + CELL_PAD_Y * 2;
}

// 欄の名前の字の大きさを決め、値を折り返す
function measureLeftRows(ctx, r) {
  return leftRows(r).map((row) => {
    const px = fitFont(ctx, row.label, LABEL_W - 12, LABEL_PX);
    if (row.contact) return { ...row, px, h: CONTACT_LINE_H * 2 + CELL_PAD_Y * 2 };
    ctx.font = font(FONT_PX);
    return { ...row, px, lines: wrapText(ctx, row.text, TEXT_W) };
  });
}

// ===== 右の段の写真の行 =====
// 写真を ① から順に、行の幅(ROW_UNITS)に入るだけ並べる。横長は 1 行に 2 枚、縦長は 1 行に 3 枚の大きさ。
//   portraits: 写真ごとに縦長かどうか(report.photos と同じ順)
// 返す値: [{ cells: [{ photo, x, w, h }], h(行の高さ) }]
function photoRows(photos, portraits) {
  const rows = [];
  let row = null;
  photos.forEach((photo, i) => {
    const slot = portraits[i] ? PORTRAIT_SLOT : LANDSCAPE_SLOT;
    if (!row || row.units + slot.units > ROW_UNITS) {
      row = { cells: [], units: 0, x: RIGHT_X, boxH: 0 };
      rows.push(row);
    }
    row.cells.push({ photo, x: row.x, w: slot.w, h: slot.h });
    row.x += slot.w + PHOTO_GAP;
    row.units += slot.units;
    row.boxH = Math.max(row.boxH, slot.h);
  });
  return rows.map((r) => ({ cells: r.cells, h: r.boxH }));
}

// 写真が縦長かどうか(画像を読んで、縦横の大きさだけを見る。読めなければ横長とみなす)。
// 正方形は横長とみなす(1 行に 2 枚の枠の方が大きく描けるため)
async function isPortraitPhoto(blob) {
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(blob);
    return bitmap.height > bitmap.width;
  } catch {
    return false;
  } finally {
    bitmap?.close?.();
  }
}

// ===== ページの組み立て =====
// どの中身をどのページのどの位置に置くかを決める(描く前に、全部のページ数を知るため)。
// 左の段と右の段は、それぞれ別に次のページへ送る
function planPages(ctx, report, portraits) {
  const pages = [];
  const pageAt = (i) => {
    while (pages.length <= i) {
      const first = pages.length === 0;
      pages.push({ first, top: first ? firstBodyTop(report) : CONT_BODY_TOP, left: [], right: [] });
    }
    return pages[i];
  };

  // ----- 左の段 -----
  let li = 0;
  let ly = pageAt(0).top;
  const nextLeft = () => {
    li++;
    ly = pageAt(li).top;
  };
  const placeLeft = (row, h) => {
    pageAt(li).left.push({ ...row, y: ly, h });
    ly += h;
  };
  for (const row of measureLeftRows(ctx, report)) {
    if (row.contact) {
      if (ly + row.h > CONTENT_BOTTOM && ly > pageAt(li).top) nextLeft();
      placeLeft(row, row.h);
      continue;
    }
    let lines = row.lines;
    for (;;) {
      if (ly + textRowH(lines.length) <= CONTENT_BOTTOM) {
        placeLeft({ ...row, lines }, textRowH(lines.length));
        break;
      }
      // 収まらない: 長い文の行(と、1 ページに入りきらない行)は、入るだけ置いて残りを次のページへ。
      // ほかの行は行ごと次のページへ
      const fit = Math.floor((CONTENT_BOTTOM - ly - CELL_PAD_Y * 2) / LINE_H);
      if (fit >= SPLIT_MIN_LINES && (row.multi || ly === pageAt(li).top)) {
        placeLeft({ ...row, lines: lines.slice(0, fit) }, textRowH(fit));
        lines = lines.slice(fit);
      }
      nextLeft();
    }
  }
  // 最後の行(連絡事項)の枠は、ページの下の余白の線まで伸ばす(中は空白のまま)
  const lastLeft = pageAt(li).left[pageAt(li).left.length - 1];
  if (lastLeft) lastLeft.h = CONTENT_BOTTOM - lastLeft.y;

  // ----- 右の段(写真の行 → 地図) -----
  let ri = 0;
  let ry = pageAt(0).top;
  const placeRight = (item, h) => {
    if (ry + h > CONTENT_BOTTOM && ry > pageAt(ri).top) {
      ri++;
      ry = pageAt(ri).top;
    }
    pageAt(ri).right.push({ ...item, y: ry });
    ry += h + ITEM_GAP;
  };
  for (const row of photoRows(report.photos, portraits)) {
    placeRight({ type: 'photos', cells: row.cells }, row.h);
  }
  placeRight({ type: 'map' }, MAP_H);
  return pages;
}

// ===== 描画 =====
// 1 ページ目の上部(案件番号の枠・タイトル・太い線)
function drawFirstHeader(ctx, report) {
  const h = headerHeight(report);
  // 案件番号の枠(緑の地に白い字。空なら枠だけ)。高さは見出しと同じ
  ctx.font = font(TITLE_PX, true);
  const boxW = Math.min(CASE_BOX_MAX_W,
    Math.max(CASE_BOX_MIN_W, Math.ceil(ctx.measureText(report.caseId).width) + CASE_PAD_X * 2));
  ctx.fillStyle = COLOR_CASE_BG;
  ctx.fillRect(LEFT, MARGIN_TOP, boxW, h);
  if (report.caseId) {
    fitFont(ctx, report.caseId, boxW - CASE_PAD_X * 2, TITLE_PX, { bold: true });
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(report.caseId, LEFT + boxW / 2, MARGIN_TOP + h / 2);
  }
  // タイトル(項目設定の固定値)。案件番号の枠の右の残りの幅の中央。入らなければ字を小さくする。空なら書かない。
  // サブタイトル(項目設定の固定値)があれば、タイトルの下に少し小さい字で出す
  const titleLeft = LEFT + boxW + TITLE_GAP;
  const titleW = RIGHT - titleLeft;
  const titleCenterX = titleLeft + titleW / 2;
  fitFont(ctx, report.title, titleW, TITLE_PX, { bold: true, minPx: 20 });
  ctx.fillStyle = COLOR_TEXT;
  ctx.textAlign = 'center';
  ctx.fillText(report.title, titleCenterX, MARGIN_TOP + h * (report.subtitle ? TITLE_MID_WITH_SUB : 0.5));
  if (report.subtitle) {
    fitFont(ctx, report.subtitle, titleW, SUBTITLE_PX, { bold: true });
    ctx.fillText(report.subtitle, titleCenterX, MARGIN_TOP + h * SUBTITLE_MID);
  }
  // 見出しの下の太い線
  ctx.fillRect(LEFT, MARGIN_TOP + h + 8, CONTENT_W, HEADER_BAR_H);
}

// 2 ページ目以降の上部: 「案件番号　タイトル（続き）　対象案件」(入らなければ字を小さくする)
function drawContinuedHeader(ctx, report) {
  const head = report.title ? `${report.title}（続き）` : '（続き）';
  const text = [report.caseId, head, report.subject].filter(Boolean).join('　');
  fitFont(ctx, text, CONTENT_W, LABEL_PX, { bold: true });
  ctx.fillStyle = COLOR_TEXT;
  ctx.textAlign = 'left';
  ctx.fillText(text, LEFT, MARGIN_TOP + CONT_HEADER_H / 2 - 4);
  ctx.fillRect(LEFT, MARGIN_TOP + CONT_HEADER_H, CONTENT_W, 4);
}

// 左の段の 1 行(欄の名前と値)
function drawLeftRow(ctx, report, row) {
  ctx.fillStyle = COLOR_LABEL_BG;
  ctx.fillRect(LEFT, row.y, LABEL_W, row.h);
  ctx.font = font(row.px);
  ctx.fillStyle = COLOR_TEXT;
  ctx.textAlign = 'center';
  ctx.fillText(row.label, LEFT + LABEL_W / 2, row.y + row.h / 2);
  ctx.strokeRect(LEFT, row.y, LABEL_W, row.h);
  ctx.strokeRect(VALUE_X, row.y, VALUE_W, row.h);
  if (row.contact) {
    drawContact(ctx, report, row);
    return;
  }
  ctx.font = font(FONT_PX);
  ctx.textAlign = 'left';
  row.lines.forEach((line, i) => {
    ctx.fillText(line, VALUE_X + CELL_PAD_X, row.y + CELL_PAD_Y + LINE_H * (i + 0.5));
  });
}

// 連絡の要否: 「通報先　要　不要」「行政　要　不要」の 2 行。選んだ方を丸で囲む(様式と同じ)。
// 欄の名前が「連絡の要否」なので、項目の名前(通報先へ連絡・行政への連絡)は短くして出す
function drawContact(ctx, report, row) {
  const groups = [['通報先', report.contactReportTo], ['行政', report.contactGov]];
  ctx.font = font(FONT_PX);
  const options = ['要', '不要'].map((text) => ({ text, w: ctx.measureText(text).width }));
  const optionsW = options.reduce((s, o) => s + o.w + RING_PAD_X * 2 + OPTION_GAP, 0);
  // 「通報先」「行政」の枠は同じ幅にする(字が入らなければ小さくする)
  const px = fitFont(ctx, groups[0][0], TEXT_W - optionsW - 16, SMALL_PX);
  const boxW = Math.max(...groups.map(([label]) => ctx.measureText(label).width)) + 16;
  const boxH = CONTACT_LINE_H - 14;
  groups.forEach(([label, value], i) => {
    const mid = row.y + CELL_PAD_Y + CONTACT_LINE_H * (i + 0.5);
    let x = VALUE_X + CELL_PAD_X;
    ctx.fillStyle = COLOR_CONTACT_BG;
    ctx.fillRect(x, mid - boxH / 2, boxW, boxH);
    ctx.strokeRect(x, mid - boxH / 2, boxW, boxH);
    ctx.font = font(px);
    ctx.fillStyle = COLOR_TEXT;
    ctx.textAlign = 'center';
    ctx.fillText(label, x + boxW / 2, mid);
    ctx.font = font(FONT_PX);
    x += boxW + OPTION_GAP;
    for (const opt of options) {
      const cx = x + RING_PAD_X + opt.w / 2;
      ctx.fillText(opt.text, cx, mid);
      if (opt.text === value) {
        ctx.beginPath();
        ctx.ellipse(cx, mid, opt.w / 2 + RING_PAD_X, FONT_PX / 2 + 8, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      x += opt.w + RING_PAD_X * 2 + OPTION_GAP;
    }
  });
}

// 写真の左上に番号を重ねる(白い字に黒い縁取り)。(x, y) は写真を描いた範囲の左上
function drawPhotoNumber(ctx, no, x, y) {
  const text = String(no);
  const tx = x + PHOTO_NO_INSET + PHOTO_NO_OUTLINE / 2;
  const ty = y + PHOTO_NO_INSET + PHOTO_NO_OUTLINE / 2;
  ctx.save();
  ctx.font = font(PHOTO_NO_PX, true);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  ctx.lineWidth = PHOTO_NO_OUTLINE;
  ctx.strokeStyle = '#000';
  ctx.strokeText(text, tx, ty);
  ctx.fillStyle = '#fff';
  ctx.fillText(text, tx, ty);
  ctx.restore();
}

// 写真を枠(w × h)に縦横比を保って収めて描く。返す値は、写真を描いた範囲 { x, y, w, h }
// (読めなかったときは枠の範囲)
async function drawPhoto(ctx, blob, x, y, w, h) {
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(blob);
    const s = Math.min(w / bitmap.width, h / bitmap.height);
    const dw = bitmap.width * s;
    const dh = bitmap.height * s;
    const dx = x + (w - dw) / 2;
    const dy = y + (h - dh) / 2;
    ctx.drawImage(bitmap, dx, dy, dw, dh);
    return { x: dx, y: dy, w: dw, h: dh };
  } catch {
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(x, y, w, h);
    ctx.font = font(SMALL_PX);
    ctx.fillStyle = '#555';
    ctx.textAlign = 'center';
    ctx.fillText('写真を読めませんでした', x + w / 2, y + h / 2);
    return { x, y, w, h };
  } finally {
    bitmap?.close?.();
  }
}

async function drawPage(page, index, total, report, mapCanvas) {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = COLOR_LINE;
  ctx.lineWidth = 2;
  ctx.imageSmoothingQuality = 'high';

  if (page.first) drawFirstHeader(ctx, report);
  else drawContinuedHeader(ctx, report);

  // 左の段(表)
  for (const row of page.left) drawLeftRow(ctx, report, row);

  // 右の段(写真 → 地図)
  for (const item of page.right) {
    if (item.type === 'photos') {
      // 枠は行の上端にそろえる(横長と縦長が同じ行に混ざると、枠の高さが違うため)。写真は枠の中に収める。
      // 番号は、写真を描いた範囲の左上に重ねる(白い字に黒い縁取り)
      for (const cell of item.cells) {
        const drawn = await drawPhoto(ctx, cell.photo.blob, cell.x, item.y, cell.w, cell.h);
        drawPhotoNumber(ctx, cell.photo.no, drawn.x, drawn.y);
      }
    } else if (item.type === 'map') {
      ctx.drawImage(mapCanvas, RIGHT_X, item.y, MAP_W, MAP_H);
      ctx.strokeRect(RIGHT_X, item.y, MAP_W, MAP_H);
    }
  }

  // ページ番号
  ctx.font = font(SMALL_PX);
  ctx.fillStyle = '#555';
  ctx.textAlign = 'center';
  ctx.fillText(`${index + 1} / ${total}`, PAGE_W / 2, PAGE_H - MARGIN_BOTTOM / 2);
  return canvas;
}

function canvasToJpegBytes(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error('ページの画像を作れませんでした'));
        return;
      }
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, 'image/jpeg', JPEG_QUALITY);
  });
}

// 報告書の PDF を作る。
//   report:   ft-report-data.js の buildReport の値
//   features: 地図データ(loadMapFeatures の値。null なら地図に緊急ポイント・ルートを描かない)
// 返す値: { blob(PDF), pageCount, missingTiles(地図で取れなかったタイルの数) }
export async function buildReportPdf(report, features) {
  const map = await renderReportMap({
    photos: report.photos, features, width: MAP_W, height: MAP_H, scale: MAP_SCALE
  });
  // 写真が縦長かどうか(1 枚ずつ読む。スマホは画像に使えるメモリが少ないため、まとめて読まない)
  const portraits = [];
  for (const photo of report.photos) portraits.push(await isPortraitPhoto(photo.blob));
  const measureCtx = document.createElement('canvas').getContext('2d');
  const pages = planPages(measureCtx, report, portraits);
  const images = [];
  for (let i = 0; i < pages.length; i++) {
    const canvas = await drawPage(pages[i], i, pages.length, report, map.canvas);
    images.push({ jpeg: await canvasToJpegBytes(canvas), width: PAGE_W, height: PAGE_H });
    // 大きな canvas はすぐ手放す(スマホは canvas に使えるメモリが少ない)
    canvas.width = 0;
    canvas.height = 0;
  }
  map.canvas.width = 0;
  map.canvas.height = 0;
  // PDF の文書の情報のタイトル: タイトル・案件番号・対象案件(タイトルが空なら、初めのタイトル)
  const title = [report.title || FT_REPORT_TITLE, report.caseId, report.subject].filter(Boolean).join(' ');
  const blob = buildImagePdf(images, { title, producer: '箕面倒木報告' });
  return { blob, pageCount: pages.length, missingTiles: map.missingTiles };
}
