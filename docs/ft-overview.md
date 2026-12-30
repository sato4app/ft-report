# ft-report（箕面倒木報告）の概要

## 1. 位置づけ

- 大阪府箕面市の森林整備計画の一環として、国土地理院地図の上で倒木のある場所を記録し、倒木処理を含めた報告を円滑に進めることを支援する、スマホで使う Web アプリ（PWA）。
- アプリ名は「箕面倒木報告」。ホーム画面の名前（アイコンの下に出る名前）とページのタイトルも同じ。
- 一般に公開するのは minoh-hiking だけで、ft-report は利用者を限定する。利用者は「利用者設定」で管理する（2026-12-22 の方針。`docs/ft-funcspec-share.md`）。
- テーマ色はオレンジ。
- 日本語のみ対応する。ただし、minoh-hiking の英語の言語設定は残す（「情報・言語」で English を選ぶと、minoh-hiking の英語の文言になる。ft-report で足した画面は日本語のまま）。
- minoh-hiking の機能は、基本的にそのまま残す。ft-report の機能は足すだけにする。

## 2. minoh-hiking との関係

- minoh-hiking（https://github.com/sato4app/minoh-hiking）を履歴ごと引き継いで作った。機能の 80〜90% は minoh-hiking と同じ。
- minoh-hiking を上流（upstream）、ft-report を下流とし、minoh-hiking の変更を git の merge で取り込み続ける。
  - コードは minoh-hiking → ft-report の一方向にだけ流す。ft-report のコードは minoh-hiking に入れない。
  - 共通部分の不具合は minoh-hiking で直してから取り込む。
- 取り込みでぶつからないよう、次のようにしている。
  - ft-report で新しく作るファイルは、名前の頭に `ft-` を付ける（新しく作るフォルダは `ft`）。
  - ft-report の処理は `ft-` の新しいファイルに置き、minoh-hiking 由来のファイルは必要な行だけを書き換える。
  - minoh-hiking 由来の英語の文言・言語の設定、保存キー（`minoh-hiking.` で始まるもの）、IndexedDB の名前などは変えない。
- 倒木報告・報告書・利用者の一覧（と所属の候補）は、サーバー（Firebase）に置いて、登録された利用者で共有する（2026-12-22。報告書は 2026-12-25 から。`docs/ft-funcspec-share.md`）。今はメールアドレスでのログインを使わず、だれでも読み書きできる（2026-12-26。同じ文書の 1.3）。だれが使っているかは、名前を入れるだけのログインで見分け、報告書作成・利用者設定・設定は管理者だけが使えるようにしている（2026-12-30。同じ文書の 5.1）。その種のコードは ft-report にだけ置く。ft-report は外部への送信を行うが、minoh-hiking 由来の文言（よくある質問の「外部へ送信しない」など）は書き換えない（2026-12-22 利用者の指示）。

## 3. 公開データ

- 地図データ（緊急ポイント・ハイキングルート・スポット）と通行止め・通行困難地点は、minoh-hiking の公開API（`https://minoh-hiking.vercel.app/api/*`）から GET で受け取る。
- 配信先（GitHub Pages・Vercel・ローカル）によらず、常に minoh-hiking の本番の API を見る（`public/js/common/config.js` の `PUBLISH_API_BASE`）。ft-report は自分の API（`api/`）を使わない。

## 4. 配信

minoh-hiking と同じ 2 段階で配信する。

| 配信先 | 位置づけ | 反映のきっかけ |
|---|---|---|
| GitHub Pages（https://sato4app.github.io/ft-report/） | テスト用 | `main` への push（`.github/workflows/pages.yml`） |
| Vercel | 本番（URL は未定） | `release` への push（GitHub Pages で確認したコミット） |

- GitHub Pages では、minoh-hiking の確認用（https://sato4app.github.io/minoh-hiking/）と同じオリジンになる。そのため、端末内のデータ（設定・写真・経路）とキャッシュが minoh-hiking と分かれない。GitHub Pages はテストにだけ使い、テストでは minoh-hiking とブラウザ（またはプロファイル）を分けて開く。
- Vercel の本番は、minoh-hiking とオリジンが分かれるので、この問題は起きない。

## 5. ft-report で変えた箇所

### 5.1 新しく作ったファイル

| ファイル | 内容 |
|---|---|
| `public/ft-manifest.webmanifest` | ft-report の manifest（名前・テーマ色（オレンジ `#ef6c00`）・アイコン） |
| `public/icons/ft-icon-192.png`・`ft-icon-512.png`・`ft-icon-180.png` | アイコン（2026-11-26 に ft-report 用の絵に差し替えた） |
| `public/icons/ft-startup-1024x1834.webp` | 起動時画面の画像（「箕面の森 倒木報告」の文字入り） |
| `assets/ft-startup-20261126-v3.odg` | 起動時画面の画像の元データ（LibreOffice Draw）。`-v1`・`-v2` は前の版。公開しない（`public/` の外） |
| `assets/ft-startup-1024x1835.png` | 起動時画面の画像の絵の部分。公開しない |
| `public/js/ft/ft-main.js` | ft-report だけの処理の入口（`initFt()`）。起動時画面の倒木報告のボタン（倒木報告・報告書作成・項目設定・利用者設定・設定・ログイン）を作り、管理者だけが使えるものを出し分ける。 |
| `public/js/ft/ft-report-screen.js` | 報告の画面（写真の選択・入力・保存・出力）。報告の種類（発見報告・処理報告・処理未完了）は、入力の画面で選ぶ |
| `public/js/ft/ft-report-data.js` | 報告書の中身の組み立て（PDF・Excel で共通）と、地図データ（緊急ポイント・ルート）の読み込み |
| `public/js/ft/ft-report-layout.js` | 報告書の様式の配置と PDF の作成 |
| `public/js/ft/ft-report-map.js` | 報告書の地図の画像 |
| `public/js/ft/ft-pdf.js` | PDF の組み立て（ライブラリを使わない） |
| `public/js/ft/ft-report-items.js` | 倒木報告・報告書作成の記入項目の一覧と、項目設定の読み書き |
| `public/js/ft/ft-item-settings.js` | 項目設定の画面（倒木報告用・報告書作成用） |
| `public/js/ft/ft-weather.js` | 発見報告の「天気・気温を調べる」（箕面大滝付近の天気・気温を Open-Meteo から取る） |
| `public/js/ft/ft-tree-report.js` | 倒木報告の画面 |
| `public/js/ft/ft-report-start.js` | 報告書作成の始めの画面（もとにする倒木報告・写真を選ぶ。保存した報告書を開く） |
| `public/js/ft/ft-admin-settings.js` | 利用者設定の画面（利用者の一覧と、1 人分の入力） |
| `public/js/ft/ft-settings.js` | 設定の画面（利用者の所属の候補） |
| `public/js/ft/ft-login.js` | ログインの画面（名前でのログインと、今は使わないメールアドレスでのログイン） |
| `public/js/ft/ft-server.js`・`ft-firebase-config.js` | サーバー（Firebase）とのやり取りと、接続先 |
| `public/js/ft/ft-photo-picker.js`・`ft-ui.js` | 写真を選ぶ一覧と、モーダルの枠・処理中の表示（共通の部品） |
| `public/css/ft-style.css` | ft-report だけのスタイル。style.css のテーマ色（緑）をオレンジに上書きする。起動時画面の倒木報告のボタンなど、ft-report で足す画面部品のスタイルもここに置く |
| `.gitattributes` | 取り込みのとき README.md・CLAUDE.md は ft-report 側を残す（`merge=ours`） |
| `docs/ft-overview.md` | この文書 |
| `docs/ft-funcspec-found.md` | 発見報告の機能仕様書（2026-11-26 実装） |
| `docs/ft-funcspec-items.md` | 項目設定の機能仕様書（2026-11-26 実装） |
| `docs/ft-funcspec-process.md` | 処理報告の機能仕様書（2026-11-27 実装。今は報告の種類で「処理報告」を選ぶだけで、ほかは発見報告と同じ） |
| `docs/ft-funcspec-share.md` | 倒木報告・報告書作成・利用者設定の機能仕様書（2026-12-22 実装） |
| `docs/ft-firebase-setup.md` | サーバー（Firebase）の用意の手順 |
| `docs/ft-firebase-dbspec.md` | サーバー（Firebase）に置くデータの仕様（倒木報告・報告書の項目、読み書きできる人、容量の目安） |
| `docs/ft-firestore.rules` | Firestore のルール（だれが読み書きできるか）。コンソールに貼り付けて使う |
| `docs/ft-funcspec-explore.md` | 探索・案内の機能仕様書（2026-11-27 実装。2026-11-28 に ft-report から外し、minoh-hiking の「場所を検索」に移した） |

### 5.2 minoh-hiking 由来のファイルで書き換えた箇所

| ファイル | 箇所 |
|---|---|
| `public/index.html` | `theme-color`（オレンジ）、`<title>`、manifest の参照先、`apple-mobile-web-app-title`、端末の言語で manifest を切り替えるスクリプト（先頭で return）、アイコンの参照先、`ft-style.css` の読み込み、起動時画面の画像の参照先、「このアプリについて」のアプリ名・URL・ソースコードのリンク |
| `public/js/common/i18n.js` | 日本語の `app.title`・`info.appNameValue`・`guide.introTitle` |
| `public/js/common/config.js` | `PUBLISH_API_BASE`（常に minoh-hiking の公開API を見る） |
| `public/service-worker.js` | `SHELL_CACHE`（ft-report の版名）と取り込んだ minoh-hiking の版のコメント、`SHELL_LOCAL_PATHS` の末尾の ft-report 専用の区画 |
| `public/js/app.js` | `initFt` の import と、起動処理の最後での呼び出し |
| `README.md` | 全面的に ft-report の内容 |

アプリの中の使い方・よくある質問は、minoh-hiking のまま変えていない。ft-report 用のものは別に作る予定で、合わないところ（「外部へ送信しない」など）があることは、ft-report の利用者に周知する（2026-12-22 の方針）。

## 6. 今後決めること

- 倒木報告に足す項目（2026-12-24 に、報告者・報告日・場所・写真・報告内容の 5 つに決め、2026-12-25 に報告の種類を足した。ほかは後から検討する。`docs/ft-funcspec-share.md` の 7）
- 項目設定の中身（倒木報告・報告書作成のそれぞれで使う項目、候補、報告内容・活動内容の定型文。`docs/ft-funcspec-items.md`）。決まるまでは今の初めの状態のまま
- 利用者の限定をどこまで行うか（`docs/ft-funcspec-share.md` の 7）
- ft-report 用の使い方・よくある質問（別に作る）
- 報告書の Excel の出力（様式の元の Excel に値と写真を入れる形を検討する）
- 倒木報告・利用者設定の今後（管理者だけが使えることをサーバーの側でも守るかなど。`docs/ft-funcspec-share.md` の 7）
- 本番（Vercel）の URL
