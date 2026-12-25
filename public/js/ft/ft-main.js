// ft-report(箕面 倒木報告)だけの処理の入口。
// minoh-hiking 由来のファイルの変更を最小限にするため、ft-report の処理はこの ft/ フォルダに置き、
// app.js の起動処理の最後で initFt() を 1 回呼ぶ。
// ファイルを足したら、service-worker.js の SHELL_LOCAL_PATHS の「ft-report 専用」の区画にも足すこと。

import { checkAppShellUpdate } from '../data/update.js';
import { checkPublishedDataUpdate } from '../data/published-data.js';
import { openTreeReport } from './ft-tree-report.js';
import { openReportStart } from './ft-report-start.js';
import { openItemSettings } from './ft-item-settings.js';
import { openAdminSettings } from './ft-admin-settings.js';
import { openSettings } from './ft-settings.js';

// 起動時画面に足す、倒木報告のボタン(上から順に並べる)。open は押したときに開く画面。
// 2026-12-22 に「発見報告・処理報告・設定」から「倒木報告・報告書作成・項目設定・管理者設定」に変え、
// 2026-12-25 に「管理者設定」を「利用者設定」に変えて「設定」を足した(どちらも利用者の指示。id は変えていない)
const FT_HOME_BUTTONS = [
  { id: 'ftBtnTree', label: '倒木報告', open: openTreeReport },         // docs/ft-funcspec-share.md の 2
  { id: 'ftBtnReport', label: '報告書作成', open: openReportStart },    // docs/ft-funcspec-share.md の 3
  { id: 'ftBtnItems', label: '項目設定', open: openItemSettings },      // docs/ft-funcspec-items.md
  { id: 'ftBtnAdmin', label: '利用者設定', open: openAdminSettings },   // docs/ft-funcspec-share.md の 4
  { id: 'ftBtnSettings', label: '設定', open: openSettings }            // docs/ft-funcspec-share.md の 4.3
];

// ft-report の初期化
export function initFt() {
  addHomeButtons();
}

// 起動時画面の左側に、倒木報告のボタンを縦に並べる(位置と見た目は ft-style.css の .ft-home-menu)。
// index.html を書き換えないよう、ボタンはここで作って #viewHome に足す
function addHomeButtons() {
  const home = document.getElementById('viewHome');
  if (!home) return;

  const nav = document.createElement('nav');
  nav.className = 'ft-home-menu';
  nav.setAttribute('aria-label', '倒木報告メニュー');

  for (const { id, label, open } of FT_HOME_BUTTONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = 'home-btn ft-home-btn';   // 見た目は既存のメニューのボタン(.home-btn)と同じ
    btn.textContent = label;
    btn.addEventListener('click', () => {
      // 既存のメニューのボタンと同じく、あわせてアプリと公開データの更新版を確認する
      // (app.js の checkForUpdates と同じ処理。app.js を書き換えないよう、ここで呼ぶ)
      checkAppShellUpdate();
      checkPublishedDataUpdate();
      open();
    });
    nav.appendChild(btn);
  }

  // 読み上げ・Tab の順で既存のメニューより先になるよう、その前に入れる
  home.insertBefore(nav, home.querySelector('.home-menu'));
}
