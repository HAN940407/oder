墨賞訂位本－GitHub 雲端自動打包 APK 專案 (v2.1)

【免裝任何軟體，3 步驟產出 APK】
1. 登入 GitHub，點右上角「+」→「New repository」，名稱填例如 mosun-booking，選「Private（私人）」並勾選「Add a README file」建立專案。
2. 解壓縮 MosunBookingApp_GitHubAPK.zip，打開裡面的 MosunBookingApp 資料夾：
   - 回到 GitHub 專案頁面，點「Add file」→「Upload files」。
   - 把 MosunBookingApp 裡面的所有檔案與資料夾（包含 .github、app、build.gradle.kts、settings.gradle.kts、gradle.properties）整批拖進去上傳，按「Commit changes」。
   （※ 若用 Mac 沒看到 .github 隱藏資料夾，按 Command + Shift + . 即可顯示）
3. 點 GitHub 上方的「Actions」分頁：
   - 等待「Build Mosun Booking APK」跑完出現綠色勾勾（約 2 分鐘）。
   - 點進該筆紀錄，捲到最下方「Artifacts」點擊「MosunBookingApp-APK」下載。
   - 解壓後把裡面的 app-debug.apk 傳到平板安裝即可使用！

【日後修改排版】
直接在 GitHub 線上編輯 app/src/main/assets/mosun_inject.css 或 mosun_inject.js 並儲存，GitHub 就會自動重新編譯新版 APK。
