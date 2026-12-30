# 成大南工升學輔導預約系統

## 部署 GAS

1. 建立一個 Google Apps Script 專案。
2. 將 `code.gs` 貼到 Apps Script 的程式碼檔。
3. 建立 HTML 檔案 `index`，將 `index.html` 的內容貼入。
4. 在 Apps Script 的「專案設定 → Script Properties」新增：
   - 名稱：`ADMIN_PASSWORD`
   - 值：自行設定的管理者密碼
5. 在編輯器選擇並執行 `setupReservationSystem`，完成 Google 授權。
6. 如需取消系統目前全部預約，請在編輯器選擇並執行一次 `clearAllBookings`。此操作會保留表頭並刪除所有預約資料，不會在一般部署時自動執行。
7. 點選「部署 → 新增部署 → Web App」：
   - 執行身分：我
   - 可存取者：所有人
8. 直接使用部署產生的 `/exec` 網址即可；GAS 託管頁面會自動使用目前部署的網址作為 API 端點。

GAS 第一次執行會自動建立「成大南工升學輔導預約系統資料」試算表。預約者需填寫學校、科系、聯絡人姓名、LINE ID 或可加 LINE 的手機號碼與 Email；資料會存入試算表，並包含在寄送至 `drhermail@gmail.com` 的管理通知中。預約完成後，系統也會寄送確認信至預約者填寫的 Email。

填寫資料後，系統會自動寄出 Email 驗證，不需管理者核准；收件者點選信中的「驗證 Email 並進入預約頁面」按鈕或連結，即可確認該 Email 的所有權並進入 GAS 預約頁面。連結自寄出起最多有效 15 分鐘，完成一筆預約後即失效；再次預約需重新驗證。系統限制同一 Email 每分鐘申請一次，整體每分鐘最多 10 次；快取可能提前失效，屆時請重新申請。若收不到驗證信，請檢查垃圾郵件匣；若 GAS 每日 Email 額度用完，頁面會提示隔日再試或聯絡管理者。Email 驗證可確認收件者實際控制填寫的信箱，但無法阻止使用真實信箱的惡意預約。

## 使用 GitHub Pages 前端

若要從 `https://drher.github.io/13/` 使用，將 GAS `/exec` 網址填入 `index.html` 的 `GAS_EXEC_URL`：

```js
const GAS_EXEC_URL = 'https://script.google.com/macros/s/.../exec';
```

不要將 `GAS_EXEC_URL` 留空後從 GitHub Pages 使用，否則請求會送到 GitHub Pages 網址而非 GAS。

更新 Apps Script 後，需要將 `code.gs` 與 `index.html` 都更新至 GAS 專案，並更新 Web App 部署至新版本。驗證信中的連結會開啟 GitHub Pages 的預約頁面，再由前端呼叫 GAS Web App API；若仍使用舊版 GAS 驗證連結，系統也會引導至 GitHub Pages。

## 管理總覽

點選頁面右上角的「管理總覽」，輸入 `ADMIN_PASSWORD`。總覽包含：

- 總預約數、預約者數與最熱門時段
- 各小時時段、各星期的圖形統計
- 學校、科系、聯絡人姓名、LINE 聯絡方式、Email、日期、時段及通知狀態

每週僅開放週一上午、週三上午及週四下午。上午時段為 09:30–10:30、10:40–11:40，下午時段為 13:30–14:30、14:40–15:40；後端亦會驗證星期與時段，避免透過其他方式送出不開放的預約。
後端以 Apps Script LockService 保護預約寫入，避免同一日期和時段被重複預約。
已預約的時段會標示「已預約」並停用；支援選項樣式的瀏覽器會以紅底顯示。空檔載入失敗時無法選擇時段，請重新整理後再試。
