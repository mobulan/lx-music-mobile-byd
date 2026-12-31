<p align="center">
  <img width="128" src="doc/images/icon.png" alt="LX Music BYD Logo">
</p>

<h1 align="center">LX Music 比亚迪车机版（Apple Music Style）</h1>

<p align="center">
  基于 <a href="https://github.com/lyswhut/lx-music-mobile">LX Music Mobile</a> 深度定制的比亚迪 DiLink 车机专属音乐播放器<br/>
  原生支持 <b>三分屏 / 七分屏</b> · <b>Apple Music 级视觉与 60fps 动效</b> · <b>逐字节奏羽化歌词</b> · <b>无损 EBU R128 音量平衡</b>
</p>

<p align="center">
  <a href="https://github.com/mobulan/lx-music-mobile-byd/releases"><img src="https://img.shields.io/badge/Release-v1.9.5--beta.0-2563eb" alt="Release Version"></a>
  <img src="https://img.shields.io/badge/Platform-BYD%20DiLink%20%2F%20Android-10b981" alt="Platform">
  <img src="https://img.shields.io/badge/ABI-arm64--v8a-6366f1" alt="ABI">
  <img src="https://img.shields.io/badge/License-Apache--2.0-f59e0b" alt="License">
</p>

<p align="center">
  <a href="https://github.com/mobulan/lx-music-mobile-byd/releases">下载安装包 (Releases)</a> ·
  <a href="CHANGELOG_BYD.md">更新日志</a> ·
  <a href="doc/UPSTREAM_SYNC.md">上游同步与架构指南</a>
</p>

---

## 界面预览

> 以下预览按比亚迪 15.6" DiLink（1920×1080）实车比例渲染，完整覆盖日常导航伴随的**三分屏**与沉浸式**七分屏**场景。

| 七分屏 · 逐字节奏羽化歌词（左封右词） | 七分屏 · 预规划待播队列 & 历史管理 |
| :---: | :---: |
| ![七分屏歌词界面](doc/images/preview-7split-lyrics.png) | ![七分屏播放队列](doc/images/preview-7split-queue.png) |
| **三分屏 · 伴随导航封面播放** | **三分屏 · 沉浸歌词与羽化呼出底栏** |
| ![三分屏封面模式](doc/images/preview-3split-cover.png) | ![三分屏歌词模式](doc/images/preview-3split-lyrics.png) |

---

## 核心特性

### 1. 比亚迪 DiLink 三分屏 / 七分屏原生适配
- **全场景分屏解锁**：完整支持新版 DiLink 系统的**三分屏（右栏窄屏 + 高德地图 70% 导航）**、**七分屏（双栏大屏）**与全屏切换，内置 `BYD_SUPPORT_SPLIT_ACTIVITY` 元数据与分屏白名单包名（默认 `com.luna.music`，支持构建时自定义）。
- **15.6" 1920×1080 实车人因排版**：针对驾驶位视距统一校准字体、行高、留白与触控热区，为系统顶部悬浮拖拽条预留安全间隙；锁稳车机专属 UI 缩放比例，修复车机冷重启后字号缩回微小尺寸的问题。
- **高字号档位兼容**：设置侧边栏与横竖屏导航宽度自适应封顶，即使开启最大系统字号也不再出现裁切或溢出。

### 2. Apple Music 级视觉重塑与 60fps 原生动效
- **无缝动态氛围背景（`AmbientBackdrop`）**：A/B 双槽交叉淡入模糊引擎，根据专辑封面实时生成柔和氛围光晕，彻底消除分屏拼接黑线与切歌退化纯黑闪烁。
- **原生 GPU 逐字节奏羽化歌词（`BYDLyricText`）**：
  - 自动解析五大在线音源（酷狗 / QQ / 网易云 / 酷我 / 咪咕）抓取的 `lxlyric` 逐字时间轴，Android 原生 Canvas + Shader 以 60fps 驱动逐字羽化推进、柔和微光与 `-2dp` 上浮；
  - 遇到停顿气口时精准定格并让已唱字句自然绽放，遇到无逐字时间轴的纯 LRC 歌词则无缝回退为平滑均匀羽化推进。
- **零跳变连续波浪级联滚动（`LyricCascadeHelper`）**：在 Android UI 线程以连续曲线同步驱动容器滚动与逐行波浪交错位移，彻底根除切行闪烁与抖动；三分屏歌词界面支持自动隐退底栏，手指向下回滑早期歌词即可通过 10 阶抖动羽化遮罩（`BYDFeatherGradient`）优雅呼出。
- **精致图标与切歌物理动效**：内置定制等线圆角矢量字体（`apple_music.ttf`）；复刻 Apple Music 三三角传送带切歌动画，并同步响应方向盘/车机物理切歌键；精简为 **列表循环 / 单曲循环 / 顺序播放 / 随机播放** 四种核心模式，配合无边框底栏、半透明 Liquid Glass 更多菜单与顶部轻提示 HUD。

### 3. Apple Music 式预规划队列与超大曲库管理（`PlayQueue` 插件）
- **预规划完整队列**：取代旧版“播一首再临时采样”的机制，在起播时即生成完整可见的待播队列，支持 **3000+ 首超大本地曲库完整持久化**，重启车机不再截断为 1000 首。
- **高效车机交互**：待播列表优先显示本地内嵌/缓存专辑封面，支持**长按三横杠拖拽调序**、**顶部下拉手势直接切换至已播历史记录**、下一首插播、全局历史记录、全部歌曲与智能列表。

### 4. 无损 EBU R128 音量平衡（Sound Check）
- **广播级响度标准**：集成基于 ITU-R BS.1770-4 / EBU R128 标准的离线响度扫描与峰值保护分析，自动遍历全部播放列表（无 1000 首上限）。
- **零音质损耗 DSP 管线**：通过原生 32-bit float PCM 音频处理器（`LoudnessGainProcessor` + `LoudnessGainBridge`）按单曲真峰值动态施加平滑增益，不破坏原始音频采样率与动态范围。开关与扫描进度收口于「设置」界面，保持播放器主界面纯粹极简。

### 5. 极速切歌引擎（±2 邻居预加载 + 本地无冷启预装）
- **±2 首多维预热（`preloadCache`）**：播放稳定后在后台低优先级预先提取并解码前后 ±2 首曲目的专辑封面（含 Fresco 内存位图预热）、在线/本地歌词与音频文件路径，切歌瞬间即达零灰框、零歌词空白。
- **本地音轨热切换与队列预装（Pre-staging）**：本地曲目切换跳过破坏性的 `TrackPlayer.stop()` 冷销毁，并将下一首本地音轨提前预装进 ExoPlayer 播放队列；同时保留尾轨哨兵保护机制，100% 兼容 EBU R128 响度切换、单曲循环、顺序尾停与车机语音同步。

### 6. 车机稳定守护与专属增强
- **电池白名单与后台防失声守护**：优化前台服务、音频焦点与电池白名单检测逻辑，解决新版 DiLink 下播放数秒失声或切歌无声问题。
- **比亚迪小迪语音 v2 深度集成**：原生接入车机语音控制（播放/暂停/上一首/下一首）并实时回传当前曲目与播放状态。
- **蓝牙 / 通知栏标题锁定**：保留并增强“固定通知栏与蓝牙显示歌曲名和歌手（不被滚动歌词替换）”选项，车机仪表盘与悬浮窗信息始终清晰。

---

## 安装与使用指南

前往 **[GitHub Releases](https://github.com/mobulan/lx-music-mobile-byd/releases)** 下载对应版本的 `arm64-v8a` 签名 APK（`LuoXue-Music-BYD-v1.9.5-beta.0-luna-37split-arm64-v8a-signed.apk`）。

### 安装前注意
1. 本车机版默认采用 `com.luna.music` 作为分屏白名单包名以同时解锁新版 DiLink **三分屏与七分屏**权限。
2. **如果车机已安装汽水音乐（包名同为 `com.luna.music`），请先卸载汽水音乐后再安装本 APK**，避免签名冲突导致安装失败。
3. 支持直接覆盖升级同签名构建的后续版本，曲库、歌单、音量平衡扫描缓存与播放队列将自动保留。

### 首次上车推荐配置
- **后台保活**：在车机「应用管理 → 落雪音乐 → 电池/自启动」中允许后台运行与关联启动。
- **音量平衡**：进入「设置 → 音量平衡」，开启开关后即可后台自动分析全部本地歌曲响度并实时生效。
- **蓝牙歌词/标题**：如需在车机仪表盘始终显示歌名与歌手，确认「设置 → 播放设置 → 固定通知栏与蓝牙标题」保持开启。

---

## 本地源码构建（Linux / macOS / Windows）

### 环境要求
- **Node.js**：`>= 18`（推荐 Node 20 LTS）
- **JDK**：JDK 17 或 JDK 21（`JAVA_HOME` 指向对应目录）
- **Android SDK**：`compileSdk 36`、`build-tools 35.0.0`、`NDK 26.1.10909125`

### 1. 安装依赖
```bash
npm install
```
> `postinstall` 会自动执行 `node scripts/patch-track-player.js` 以应用原生 `LoudnessGainProcessor` 与音频管线补丁。

### 2. 配置发布签名
在 `android/` 目录下创建 `keystore.properties`（已被 `.gitignore` 忽略，切勿提交到仓库）：
```properties
MYAPP_UPLOAD_STORE_FILE=your-release.keystore
MYAPP_UPLOAD_KEY_ALIAS=your-key-alias
MYAPP_UPLOAD_STORE_PASSWORD=your-store-password
MYAPP_UPLOAD_KEY_PASSWORD=your-key-password
```

### 3. 构建 `arm64-v8a` Release APK（比亚迪车机推荐）
```bash
cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon
```
构建产物位于：
```text
android/app/build/outputs/apk/release/lx-music-mobile-v1.9.5-beta.0-arm64-v8a.apk
```
如需自定义分屏包名（例如编译普通独立包名版本），可附加 `-PbydPackageId=...` 参数：
```bash
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a -PbydPackageId=cn.toside.music.mobile --no-daemon
```

---

## 核心魔改模块速览

```text
src/
├── screens/PlayDetail/AppleMusic/   # Apple Music 播放主界面、三分/七分屏布局、逐字歌词与动效
│   ├── AmbientBackdrop.tsx          # A/B 双槽无缝模糊动态背景
│   ├── AppleControls.tsx            # 播控栏、三三角切歌动效、4 模式极简底栏与 HUD
│   ├── AppleLyricView.tsx           # 逐字歌词容器、原生态波浪滚动与三分屏羽化底栏
│   ├── lxLyricParser.ts             # 五大在线源 lxlyric 逐字时间轴解析与严格对齐
│   └── motionCurves.ts              # 60fps 动效曲线与切歌物理参数
├── plugins/
│   ├── playQueue/                   # Apple Music 式预规划队列引擎、持久化与拖拽重排
│   ├── loudness/                    # EBU R128 / ITU-R BS.1770-4 全曲库响度扫描与调度
│   └── player/                      # TrackPlayer 队列预装、本地热切换与事件守护
├── core/music/preloadCache.ts       # ±2 曲目封面 / 位图 / 歌词 / 路径 LRU 预加载缓存
└── components/common/               # AppleLyricText / FeatherGradient / AppleIcon 原生封装

android/app/src/main/java/cn/toside/music/mobile/
├── utils/
│   ├── AppleLyricTextView.java      # 60fps 原生逐字羽化推进 + 气口停顿绽放 + 微光上浮
│   ├── LyricCascadeHelper.java      # Android UI 线程零跳变连续波浪级联滚动
│   └── FeatherGradientViewManager.java  # 10 阶抖动平滑羽化渐变视图
└── ...                              # BYD Voice v2、AudioGuard 与原生 DSP 桥接
```

---

## 致谢与项目协议

> 后续如何低冲突同步上游新版本？请查看 [上游同步与可维护性指南（doc/UPSTREAM_SYNC.md）](doc/UPSTREAM_SYNC.md) 与 [更新日志（CHANGELOG_BYD.md）](CHANGELOG_BYD.md)。

本项目基于开源项目 **[lyswhut/lx-music-mobile](https://github.com/lyswhut/lx-music-mobile)** 进行二次开发，遵循 **[Apache License 2.0](LICENSE)** 许可证及上游 LX Music 补充协议：

1. 本项目仅用于个人学习、车机交互体验探索与技术交流，**完全免费、开源、无任何商业用途**。
2. 本项目本身不内置、不提供任何受版权保护的在线音频资源，音频与歌词数据来源均由使用者自行配置的本地文件或第三方自定义源提供。
3. 使用者应严格遵守所在地区法律法规并尊重音乐版权；因使用本软件产生的任何版权或合规责任由使用者自行承担。
4. 感谢 **lyswhut** 及 LX Music 开源社区的长期贡献。
