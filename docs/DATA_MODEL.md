# 資料模型與備份

## IndexedDB

Dexie 資料庫名稱 `youkongma-local`，版本 1，`events` 以活動 ID 為主鍵並索引更新時間及日期範圍。每筆活動包含：

- 活動名稱、日期範圍、IANA 時區、活動長度、候選間隔、每日搜尋窗和跨午夜設定。
- 必要出席者 ID。
- 成員 ID、姓名、必要出席標記、解析及人工新增的時段。
- 原始訊息、發言者、來源、發送時間、參考日及解析提醒。
- 建立及更新時間。

區間時間是 UTC epoch 毫秒；顯示時轉換至活動 IANA 時區。availability 用 `available`、`unavailable`、`possible` 加 `confirmed` 表示。解析來源字串追蹤對應原文或人工/CSV 來源。

## JSON 備份

外層含 `format: youkongma-backup`、`schemaVersion: 1`、`exportedAt` 和完整活動陣列。還原前使用 Zod 驗證全部資料，遇到錯誤或不支援版號時不寫入部分內容。還原採活動 ID 覆蓋同 ID 資料、保留其他既有活動。

備份含活動名稱、成員名稱、聊天原文及人工校對結果，應由使用者自行妥善保存。此版本沒有自動雲端同步。

## 清除

可在活動紀錄刪除單一活動，或在頁尾清除全部本機活動。全部清除會要求瀏覽器確認並清空 IndexedDB；清除後顯示空白起始畫面。

## 版本策略

資料庫現為 v1、備份 schema v1。未來更改欄位需新增 Dexie version/migration，並以舊備份測試；目前沒有舊版正式資料，故無既存升級 migration。
