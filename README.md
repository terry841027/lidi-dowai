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
- `js/skins.js`：像素、忍者兩種風格的雷達畫法
- `js/alert.js`：對準與被鎖定時的震動、提示音
- `js/blocks.js`：把地圖圖磚簡化成純色塊
- `js/skin.js`、`pixel.css`、`ninja.css`：風格切換與樣式

字型為 Noto Sans TC 與 Yuji Boku 的子集，授權見 `assets/*-OFL.txt`。`assets/title.woff2` 只含介面用到的字，新增文案時要重新製作，否則會改用系統字型。

## 發布

改完檔案後先執行 `python3 tools/stamp.py` 再提交，避免手機把新舊檔案混用。
