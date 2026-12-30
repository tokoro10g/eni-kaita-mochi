# AGENTS.md

## プロジェクト概要
- **タイトル:** 絵に描いた餅 (E ni Kaita Mochi)
- **設計書:** `design/GDD.md`
- **キャラクター原画:** `design/boy.png`（配信用コピー: `public/boy.png`）
- **技術構成:** Vite + TypeScript + HTML5 Canvas 2D（外部物理エンジン不使用の軽量実装）

## Git / GitHub アカウント設定（必須）
- このリポジトリの Git 操作および `gh` コマンドは必ず **`tokoro10g`** を使用すること。
  - `git config user.name "tokoro10g"`
  - `git config user.email "tokoro10g@tokor.org"`
- `gh` でリポジトリ作成・Push・PR などの操作を行う前に、`gh auth status` でアクティブアカウントが `tokoro10g` になっていることを確認する（別アカウントが有効な場合は `gh auth switch --user tokoro10g` で切り替える）。

## 開発・ビルドコマンド
- 開発サーバー（LAN/スマホ検証用に `0.0.0.0` で待ち受け）: `npm run dev`
- 型チェック: `npm run typecheck`
- 本番ビルド: `npm run build`

## UI・実装ルール
- **手描き風の味を活かす:** `design/boy.png` のゆるい手描きテイストに合わせ、方眼ノート紙面・木枠キャンバス・手描き揺れ線（`src/sketchDraw.ts`）で統一する。
- **フォント:** `Yomogi` を使用し、擬似ボールドを避けるため **太字（`bold` / `font-weight: 700` 等）は使用しない**（常に `400` / Regular）。
- **仮想座標系:** 幅 `360` × 高さ `640` ベースで物理・口幅判定を固定し、縦長端末では上部のお絵かきエリアのみ拡張する。
- **リザルト画像:** お茶ボタン・音声ボタン・ゲーム中ヘッダーを含めず、坊や・餅・胃袋＋吹き出しセリフが主役になる専用レイアウトで生成する（`src/shareImage.ts`）。
