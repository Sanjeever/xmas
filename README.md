# 八音树

一份 2026 年的圣诞网页礼物，延续仓库 2022 与 2023 年的历史：

- **2023 年的树**（`e8a5f45`）：重构为覆雪挪威云杉与古典胡桃木八音盒底座，保留四色复古吹制玻璃音灯的正面相对音阶排布，自下而上对应 C5–C6 一个自然大调八度，支持 360° 拖拽惯性观赏与双击回正。
- **2022 年的雪人**（`66e4402`）：保留飘雪与那只会挥手的雪人彩蛋（重塑为佩戴针织帽与围巾的团雪雪人及深古铜 `2022` 铭牌；连敲树干 3 次，或在树上弹响《铃儿响叮当》前六音 `3 3 3 3 3 3`）。
- **2026 年的铃声与信**：铃声由 Rust 编译为 WebAssembly，在浏览器 `AudioWorklet` 中实时合成多泛音八音盒音色、立体声声像与混响；在不支持 `AudioWorklet` 的非安全上下文中，改用同一份 `.wasm` 模块渲染立体声 `AudioBuffer`。弹出的旋律连同 10ms 精度的停顿间隔与可选附言会编码进 URL hash（`#m=...`），仅在链接内传递，不经过服务器。
- **2026 年的手绘邮件贺卡**（`card/`）：基于同一套「八音树」与雪人意象，由水彩炭笔明信片底画与 Python 合成脚本生成适合邮件直显的循环动图 [`card/xmas-card-2026.gif`](card/xmas-card-2026.gif)。

## 弹奏与分享

- 鼠标点击、触屏轻点，或键盘数字键 `1`–`8` / 字母键 `A`–`K` 可弹响八盏灯。
- 下方音迹按真实间隔排列音点，长停顿与连音会直接留在线上。
- 点击树顶星星可回放当前旋律；收到链接的朋友点亮星星即可按原节奏重听，也可以回寄一首。

## 链接编码

`#m=<base64url>` 采用版本号 + 紧凑二进制布局（实现见 [`src/melody/codec.ts`](src/melody/codec.ts)）：

- 自弹录制最多 96 个音符，单次录制间隔上限 8 秒。分享链接最多容纳 255 个音符，可保存完整的预设编曲（量化精度 10ms，支持和音 `dt = 0`）。
- 间隔不超过 150ms 占 1 字节，其余占 2 字节。
- 含伴奏的旋律在音符后附加位图，每个音符占一位，收信回放时按标记轻敲伴奏。
- 附言可选，限 48 个字符（最多 192 字节 UTF-8）。

## 本地开发

环境要求：Node.js、pnpm；如需重新编译 `.wasm`，另需 Rust 工具链及 `wasm32-unknown-unknown` 目标（仓库已附带编译产物 `src/assets/bell_synth.wasm`）；如需重新生成手绘邮件贺卡动图，另需 `uv`（依赖定义于 `card/pyproject.toml`）。

```sh
pnpm install
pnpm dev
```

常用命令：

```sh
pnpm build       # Vue 类型检查并构建生产包
pnpm preview     # 预览生产构建
pnpm test        # 运行旋律编解码测试
pnpm lint        # 使用 Oxlint 检查代码
pnpm format      # 使用 Oxfmt 格式化
pnpm format:check # 检查格式
pnpm wasm:test   # 运行 Rust 合成器单元测试
pnpm wasm:build  # 从 crates/bell-synth 重新编译 src/assets/bell_synth.wasm
pnpm card:build  # 从 card/ 生成邮件贺卡动图 card/xmas-card-2026.gif
```

## 致谢

- 2022 年雪人造型改写自 [pokecoder 的 CodePen 作品](https://codepen.io/pokecoder/pen/abLLwQM)。
