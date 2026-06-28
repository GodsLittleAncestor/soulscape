# 更新日志

## [0.1.0] - 2025-06-28

### 新增
- 实时面部表情识别（6 种表情 + 5 种姿态）
- AI 语音对话（DeepSeek 大模型集成）
- 4 种 AI 对话风格（温柔 / 理性 / 犀利 / 幽默）
- 3D 音频可视化（FFT 频谱驱动柱子网格）
- 系统音频采集（getDisplayMedia）
- 个人历程分析（原生家庭 / 成长经历 → AI 心理学报告）
- 情绪日记自动生成
- 用户注册登录系统
- Edge TTS 语音合成
- 网易云音乐集成（搜索 / 歌单 / 日推 / 歌词）
- 主题系统（内置 4 套 + 自定义主题）
- 主题轮播功能
- 地面 EQ 调节
- 脉冲特效、流星触发

### 修复
- showPlayerPanel 硬编码为 false 的 bug
- vite.config.ts 中未定义变量 err 导致的异常
- local-server.mjs 重复注册 express.json 中间件
- index.html lang 属性修正为 zh-CN

### 变更
- 补充 .env.example 环境变量模板
- 优化 UI 组件移动端响应式布局

---

格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。
