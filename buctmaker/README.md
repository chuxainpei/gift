# 叠个北化 · BUCTMaker 0.6.8

[开始游戏](https://pkusi.com/buctmaker/)：将同级校园建筑滑动合成，从风雨操场走到昌平图书馆。含 11 个独立建模建筑。地图可旋转、可双指缩放；车沿道路行驶、河水从桥下流过，行人和鸭子也会移动。切换后台或启用减少动态时，暂停景物动画。不同季节、雨雪、昼夜自动渐变。

- 图鉴、旧局续玩、撤回及对局记录；数据留在浏览器，不上传。分享图为 1440×1800 明信片，可从手机分享或电脑下载。
- iPhone：Safari → 分享 → 添加到主屏幕。Android：Chrome → 安装应用，也可从游戏菜单下载已签名 APK。两端网页安装版首次联网打开后可离线；APK 是另外的联网 WebView 应用，独立存档，支持 Android 8+。
- 生产版为 `release/BUCTMaker-0.6.8.html`；同目录部署时将其命名为 `index.html`，并复制 `public/` 内的文件。HTTPS 路径为 `/buctmaker/`，服务工作器仅处理游戏目录中列明的页面与图标，不缓存 APK。

## 本地开发和构建

Node 22.12+ 或 24，Python 3.10+。进入本目录：

```sh
npm ci
npm test
npm run build
npm run dev
```

构建生成 `dist/` 与自包含的 `proof/BUCTMaker-0.6.8.html`。含安装功能的版本要和 `public/` 中的资源一起通过 HTTP 本机或 HTTPS 测试。模型源是 `tools/campus.py`、`tools/teaching.py` 与 `tools/finish.py`；构建时生成压缩网格。位图安装图标的生成脚本需要 Pillow 与 Inkscape，已有成品，不必另装即可构建。

在支持的电脑上安装 Playwright Chromium、WebKit 后，`node qa/live-068.mjs` 和 `node qa/pwa-068.mjs` 是可选浏览器检查。若已有 Chromium，可用 `CHROME` 指向可执行文件。

`android/` 为独立 Android 壳与导航测试源码。使用官方 Android SDK Platform 35、Build Tools 35.0.0、JDK、Python 及 zip；在 `android/` 运行 `sh build.sh`。默认只构建未签名输出，需要外部签名配置才会生成可安装包。仓库不含签名私钥或密码。

## 参考与许可证

这是游戏地图，不代表校内真实布局。来源链接见 `notes/sources-v03.json`，按面积排序口径见 `notes/merge-size-order.md`。院内、背面及园林有建模取舍。

视觉参考 April Zhu 的 [Pocket City · Kyoto](https://april-zhu.com/pocketcity/skill/pocket-city-gion)，不含其脚本、素材或地图。规则与存档基于 Derek Wang 的 [OpenCityMaker](https://github.com/derek-wangpch/OpenCityMaker)（MIT）。Outfit 字体为内嵌子集，遵循 OFL。地图、标识与校园模型独立绘制；未附学校、摄影师或用户提供的参考照片。许可证见 LICENSE、fonts/ 和 standalone HTML 内嵌声明。
