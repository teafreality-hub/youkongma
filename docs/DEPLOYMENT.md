# 部署與離線使用

## 產出靜態網站

```sh
npm ci
npm test
npm run typecheck
npm run build
```

將專案的 `dist/` 內容發布到支援 HTTPS 的靜態網站主機。一般根目錄部署會使用 `/` 作為 Vite base。GitHub Actions 部署時，`vite.config.ts` 會依儲存庫名稱自動設定 base：一般專案使用 `/<repo>/`，`<帳號>.github.io` 個人/組織網站使用 `/`。Service Worker、manifest 與圖示會一起使用該路徑。

Cloudflare Pages 等靜態主機可以用 `npm run build` 建置並發布 `dist/`。建立主機帳號、選擇公開網域或真的發布網站都需由專案所有者自行決定；本次沒有上傳或公開部署。

## GitHub Pages 免費公開部署

GitHub Free 可將公開儲存庫發布到 GitHub Pages；標準 GitHub Actions runner 對公開儲存庫免費。請注意，程式碼與網站都會公開，適合這個無後端工具；活動資料仍只存於每位使用者自己的瀏覽器。

1. 在 GitHub 建立名為 `youkongma` 的**公開**儲存庫，預設分支使用 `main`。把本專案根目錄的檔案（包含 `.github/workflows/deploy.yml`）推送到該儲存庫根目錄。
2. 到儲存庫的 **Settings → Pages → Build and deployment → Source**，選擇 **GitHub Actions**。
3. 推送到 `main` 後，工作流程會安裝鎖定依賴、建置 `dist/` 並發布。之後每次推送到 `main` 都會自動更新網站；也可在 **Actions** 頁面手動執行 `Deploy to GitHub Pages`。
4. 發布完成後，專案網址格式為 `https://<GitHub帳號>.github.io/youkongma/`。若預設分支不是 `main`，請先將 `.github/workflows/deploy.yml` 的 `branches` 改成實際分支名稱。
5. 在手機瀏覽器開啟 HTTPS 網址，可用瀏覽器的「加入主畫面」安裝為 PWA。資料不會在不同手機或瀏覽器間同步。

首次發布須在 GitHub 建立儲存庫並推送程式碼；本專案資料夾目前未連接 GitHub 儲存庫，這些步驟尚未執行。GitHub 官方說明：[Pages 發布來源](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)、[GitHub Pages 方案資格](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)、[Actions runner 費用](https://docs.github.com/en/actions/concepts/billing-and-usage)。

## 本機預覽

```sh
npm run build
npm run preview -- --host 127.0.0.1
```

使用 `http://127.0.0.1:4173` 確認正式建置。首次開啟必須可連線，以下載靜態資源與 Service Worker；載入完成後可離線重整。Service Worker 只在 HTTPS 或 localhost 生效。

## 手機安裝

在支援 PWA 安裝的瀏覽器以 HTTPS 開啟網站，使用瀏覽器的「安裝」或「加入主畫面」。安裝選項與圖示支援依瀏覽器/作業系統而異。已載入的程式和同源檔案可離線使用；IndexedDB 資料仍只存於該裝置/瀏覽器。

## 更新及回復

重新發布新的 `dist/` 後，Service Worker 啟用新版本並清除舊 shell cache。若使用者仍看見舊頁面，重新載入兩次或重新開啟已安裝的應用。活動資料存在 IndexedDB，不受網站靜態檔更新影響。大版本資料模型更新須先加入 Dexie migration。
