# TimeGO 版本号

每次修改项目时，将用户可见的版本号递增一位。版本按十进制进位，例如 `0.3.9 → 0.4.0`、`0.9.9 → 1.0.0`。

同步更新 `package.json`、`package-lock.json` 的项目版本和 `android/app/build.gradle` 的 `versionName`，并将 Android 的 `versionCode` 加 1。

每次生成 Android 安装包时，将对应版本的提交推送到 `main`，并推送 `TimeGo_v<版本号>` 标签。等待发布流程完成，确认 GitHub Releases 已附上同版本 APK。
