# 哩底叨位

傳連結給朋友，就能在圓形雷達上互看方位的網頁。純靜態網站，不需要安裝、建置或帳號。

- 最多 8 人；自己沒分享定位，就看不到別人的位置
- 位置以 AES-GCM 加密，經公共 MQTT 中繼站即時轉送，不存檔；金鑰只在連結的 `#` 後面
- 切走或關掉網頁就停止定位；只在自己的裝置記住暱稱
- 道路預設關閉，打開才向 OpenStreetMap 載入圖磚

## 本機執行

    python3 -m http.server 8000

開啟 http://localhost:8000 。定位功能需要 HTTPS 或 localhost。

## 檔案

- `js/app.js`：畫面與流程
- `js/room.js`：房間、加密、成員
- `js/mqtt.js`：中繼站連線
- `js/geo.js`：定位、指南針、方位計算
- `js/radar.js`：雷達與道路繪製

標題字型為 Dela Gothic One 的子集，授權見 `assets/title-font-OFL.txt`。`assets/title.woff2` 只含目前用到的字，改標題或按鈕文案時要重新製作。
