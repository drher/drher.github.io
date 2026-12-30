# 成大南工升學輔導預約系統

## 部署 GAS

1. 建立一個 Google Apps Script 專案。
2. 將 `code.gs` 貼到 Apps Script 的程式碼檔。
3. 建立 HTML 檔案 `index`，將 `index.html` 的內容貼入。
4. 在 Apps Script 的「專案設定 → Script Properties」新增：
   - 名稱：`ADMIN_PASSWORD`
   - 值：自行設定的管理者密碼
   - 名稱：`VERIFICATION_SECRET`
   - 值：用安全隨機產生器建立的 32 位元組以上密鑰，例如在自己的 Windows PowerShell 執行以下指令，將輸出複製至 Script Properties，勿公開或提交至儲存庫：
     ```powershell
     $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
     $bytes = New-Object byte[] 32
     $rng.GetBytes($bytes)
     [Convert]::ToBase64String($bytes)
     $rng.Dispose()
     ```
5. 在編輯器選擇並執行 `setupReservationSystem`，完成 Google 授權。
6. 點選「部署 → 新增部署 → Web App」：
   - 執行身分：我
   - 可存取者：所有人
7. 直接使用部署產生的 `/exec` 網址即可；GAS 託管頁面會自動使用目前部署的網址作為 API 端點。

GAS 第一次執行會自動建立「成大南工升學輔導預約系統資料」試算表。預約者需填寫學校、科系、聯絡人姓名、LINE ID 或可加 LINE 的手機號碼與 Email；資料會存入試算表，並包含在寄送至 `drhermail@gmail.com` 的管理通知中。預約完成後，系統也會寄送確認信至預約者填寫的 Email。

填寫資料後須先接收 Email 驗證，點選信中的「驗證 Email 並進入預約頁面」按鈕或連結，才能進入 GAS 預約頁面。連結自寄出起最多有效 15 分鐘，完成一筆預約後即失效；再次預約需重新驗證。系統限制同一 Email 每分鐘申請一次，整體每分鐘最多 10 次；快取可能提前失效，屆時請重新申請。若收不到驗證信，請檢查垃圾郵件匣；若 GAS 每日 Email 額度用完，頁面會提示隔日再試或聯絡管理者。Email 驗證無法阻止使用真實信箱的惡意預約。

## 使用 GitHub Pages 前端

若要從 `https://drher.github.io/13/` 使用，將 GAS `/exec` 網址填入 `index.html` 的 `GAS_EXEC_URL`：

```js
const GAS_EXEC_URL = 'https://script.google.com/macros/s/.../exec';
```

不要將 `GAS_EXEC_URL` 留空後從 GitHub Pages 使用，否則請求會送到 GitHub Pages 網址而非 GAS。

更新 Apps Script 後，需要將 `code.gs` 與 `index.html` 都更新至 GAS 專案，並更新 Web App 部署至新版本；驗證信中的連結會開啟該 GAS 部署的頁面。

## 管理總覽

點選頁面右上角的「管理總覽」，輸入 `ADMIN_PASSWORD`。總覽包含：

- 總預約數、預約者數與最熱門時段
- 各小時時段、各星期的圖形統計
- 學校、科系、聯絡人姓名、LINE 聯絡方式、Email、日期、時段及通知狀態

每日預約時段以小時為單位（09:00–21:00），使用下拉式選單選擇；後端以 Apps Script LockService 保護預約寫入，避免同一日期和時段被重複預約。
已預約的時段會標示「已預約」並停用；支援選項樣式的瀏覽器會以紅底顯示。空檔載入失敗時無法選擇時段，請重新整理後再試。
