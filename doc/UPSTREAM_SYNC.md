# 上游同步与可维护性指南（Upstream Sync Playbook）

本仓库基于官方上游 **[lyswhut/lx-music-mobile](https://github.com/lyswhut/lx-music-mobile)** 维护，所有比亚迪车机适配均严格遵循**“高内聚插件化 + 最小核心钩子”**原则，确保后续上游发布 `v1.9.5`、`v1.9.6` 或更新版本时可低冲突合并升级。

---

## 一、分支与远程拓扑

| 名称 | 指向 | 作用 |
| :--- | :--- | :--- |
| `origin` | `https://github.com/mobulan/lx-music-mobile-byd.git` | 本比亚迪车机版主仓库（默认分支 `byd-car`） |
| `upstream` | `https://github.com/lyswhut/lx-music-mobile.git` | 洛雪官方上游（只拉不推） |
| `byd-car` | 主开发与发布分支 | 当前基线：上游 `v1.9.5-beta.0`（`e93d258`）+ 比亚迪车机增强 |
| `master` | 上游稳定基线镜像 | 对应上游 `v1.9.4`（`c7ea485`），便于查阅原始差异 |

首次克隆后如需建立上游追踪：
```bash
git remote add upstream https://github.com/lyswhut/lx-music-mobile.git
git fetch upstream
```

---

## 二、改动边界清单（可追溯性索引）

### 1. 独立新增模块（与上游零文件冲突）

这些目录和文件完全属于 BYD 车机版新增，同步上游时不会产生代码冲突：

- **Apple Music 播放界面与 60fps 动效**：`src/screens/PlayDetail/AppleMusic/`（含 `AmbientBackdrop`、`AppleControls`、`AppleLyricView`、`AppleProgressBar`、`lxLyricParser`、`motionCurves`、`trackQuality`、`trackTransition`）
- **Apple Music 式预规划队列引擎**：`src/plugins/playQueue/`（完整持久化、3000+ 曲库支持、拖拽调序、历史、智能列表）
- **无损 EBU R128 音量平衡**：`src/plugins/loudness/`、`src/utils/nativeModules/loudness.ts`、`android/.../loudness/`
- **±2 邻居预加载缓存**：`src/core/music/preloadCache.ts`
- **原生 GPU 渲染与车机守护模块**：
  - `android/.../utils/{AppleLyricTextView,AppleLyricTextViewManager,LyricCascadeHelper,FeatherGradientViewManager,BlurBoxViewManager,AudioGuardModule,AudioGuardPackage}.java`
  - `android/.../voice/`（比亚迪小迪语音 v2 全套接收、中继与状态回传）
  - `android/.../eq/`（10 段 Media3 Biquad 均衡器）
  - `android/.../lanImport/`（局域网扫码导入自定义源）
- **自定义图标字体与构建补丁**：`scripts/build-apple-icons.mjs`、`scripts/patch-track-player.js`、`android/app/src/main/assets/fonts/apple_music.ttf`、`src/resources/fonts/apple_music.json`、`src/components/common/{AppleIcon,AppleLyricText,BlurBox,FeatherGradient}.tsx`
- **设置项独立组件**：`src/screens/Home/Views/Setting/settings/Player/{VolumeLeveling,Equalizer,IsEnableAudioGuard,IsFixedNotificationTitle,IsShowVoiceTip}.tsx`、`.../Basic/SourceSpeedtest.tsx`、`.../UserApiEditModal/ScriptImportLan.tsx`

### 2. 上游核心触点（合并上游时需重点核对）

| 区域 | 触点文件 | 保留原则 |
| :--- | :--- | :--- |
| **分屏与包名** | `android/app/build.gradle`、`AndroidManifest.xml`、`proguard-rules.pro`、`MainActivity.java`、`MainApplication.java` | 保留 `bydPackageId`（默认 `com.luna.music`）、`BYD_SUPPORT_SPLIT_ACTIVITY=1`、`resizeableActivity=true`、R8 `-keep` 规则与新注册的原生 Package |
| **车机 UI 缩放** | `src/utils/pixelRatio.ts`、`windowSizeTools.ts`、`src/components/SizeView.tsx`、`Text.tsx`、`Icon.tsx` | 保留 `dpScale <= 1.3` 物理屏校准与 `allowFontScaling=false`（防重启字号塌缩） |
| **播放内核与预装** | `src/core/player/{player,playInfo}.ts`、`src/plugins/player/{playList,utils,service,index}.ts`、`src/core/init/player/{player,preloadNextMusic}.ts`、`src/core/lyric.ts`、`src/core/music/local.ts` | 保留 `playQueueEngine` 接入、`preloadCache` 0ms 注入、本地热切换与 `prestageNextTrack` 队列预装、4 模式自动迁移 |
| **TrackPlayer 补丁** | `package.json`（`postinstall`）、`scripts/patch-track-player.js` | 上游若升级 `react-native-track-player`，重新核对 `patch-track-player.js` 对 `LoudnessGainProcessor`、`EqAudioProcessor`、`MetadataManager` 的注入点 |
| **播放详情入口** | `src/screens/PlayDetail/{index,Vertical/index,Horizontal/index}.tsx`、`src/screens/Home/Vertical/{Content,DrawerNav}.tsx`、`src/screens/Home/Views/Setting/Horizontal/index.tsx` | 保留 Apple Music 播放页与最大字体抽屉宽度上限 |

---

## 三、跟进上游新版本标准流程

```bash
# 1. 拉取上游最新代码（稳定版用 upstream/master，测试版用 upstream/dev）
git fetch upstream
git checkout byd-car
git merge upstream/master    # 或 upstream/dev

# 2. 解决冲突后，更新依赖并重新应用 TrackPlayer 原生补丁
npm install
node scripts/patch-track-player.js

# 3. 核验关键改动文件 Lint & TypeScript（无新增错误）
npx eslint src/screens/PlayDetail/AppleMusic src/plugins/playQueue src/plugins/loudness src/core/music/preloadCache.ts src/plugins/player/playList.ts src/core/player/player.ts
npx tsc --noEmit

# 4. 编译 arm64-v8a Release APK
export JAVA_HOME="$HOME/.local/opt/jdk-21"
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/build-tools/35.0.0:$PATH"
cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon
```

### 发布前必检清单（Release Verification）
1. `apksigner verify --verbose --print-certs`：确认 v1 + v2 签名有效；
2. `aapt2 dump badging`：确认 `package: name='com.luna.music'`、`native-code: 'arm64-v8a'` 及版本号与 `package.json` 一致；
3. `aapt2 dump xmltree ... AndroidManifest.xml`：确认字面整型 `BYD_SUPPORT_SPLIT_ACTIVITY=1` 存在；
4. 检查 `assets/index.android.bundle` Hermes 魔数（`c61fbc03`）及 DEX 中 `AppleLyricTextView`、`setWordTimings`、`onAfterUpdateTransaction`、`LyricCascadeHelper`、`BYDFeatherGradient`、`LoudnessGainBridge` 未被 R8 裁切。
