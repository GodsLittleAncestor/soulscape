# SoulScape 灵境 — AI 情绪陪伴空间

## 项目简介

SoulScape 是一个多模态 AI 情绪陪伴系统。通过实时面部表情识别 + 语音交互 + 大语言模型对话 + 3D 音频可视化，构建了一个能够"看见"用户情绪的 AI 空间。

### 核心功能
- 😊 实时面部表情识别（6种表情 + 5种姿态，基于 CNN 的 face-api.js）
- 💬 AI 语音对话（DeepSeek 大模型 + Web Speech API）
- 🎭 4种 AI 对话风格（温柔/理性/犀利/幽默），各自独立语音
- 🎵 系统音频采集 + FFT 频谱分析驱动 3D 地形
- 🧠 个人历程分析（原生家庭/成长经历 → AI 深度心理学报告）
- 📊 情绪日记自动生成
- 🔐 用户注册登录系统

### 技术栈
| 层级 | 技术 |
|---|---|
| 前端 | React 19 + TypeScript + Tailwind CSS |
| 3D 渲染 | Three.js + React Three Fiber + GLSL Shaders |
| AI 表情识别 | face-api.js（TinyFaceDetector + FaceExpression，浏览器端推理） |
| 大语言模型 | DeepSeek API（对话/分析/日记生成） |
| 语音 | Web Speech API（STT + TTS） |
| 音频采集 | getDisplayMedia() 捕获系统音频 → Web Audio API AnalyserNode 1024点 FFT → 低/中/高频分别驱动 3D 特效 |
| 后端 | Express（Node.js） |
| 数据存储 | 浏览器 localStorage + JSON 文件 |

### 音频采集流程
```
用户点击左侧菜单"采集" → 浏览器弹出共享对话框 → 选择任意窗口/标签页
        │
        ▼
getDisplayMedia() 捕获系统音频流
（浏览器安全策略要求用户主动触发，无法自动启动）
        │
        ▼
AudioContext.createAnalyser()
  - fftSize: 1024 → 512 个频段
  - smoothingTimeConstant: 0.8
        │
        ▼
  ┌─────────────────────────────────┐
  │ 低频(0-128)   → 地面波纹 + 中心柱子弹跳  │
  │ 中频(128-384) → 大范围波浪 + 发光变化   │
  │ 高频(384-512) → 边缘尖峰 + 流星触发     │
  └─────────────────────────────────┘
        │
        ▼
  160×160 实例化柱子网格实时高度更新（25600根）
```

## 快速开始（新同学看这里）

```bash
# 1. 克隆仓库
git clone git@gitee.com:godslittleancestor/soulscape.git
cd soulscape

# 2. 安装依赖（这一步会下载 ~350MB，等几分钟）
npm install

# 3. 配置 API Key
# 复制 .env.example 为 .env，然后把 DeepSeek Key 填进去
cp .env.example .env
# 编辑 .env，把 LLM_API_KEY= 后面改成你的密钥

# 4. 启动
npm run dev
# 浏览器打开 http://localhost:3000
```

> ⚠️ **为什么 clone 下来只有 40MB，但 npm install 后变成 500MB+？**
> 
> Git 只存源码，`node_modules`（依赖包目录）不上传。`npm install` 会根据 `package.json` 自动下载所有依赖，跟你本地一模一样。这就是为什么你的文件夹大、别人下下来小——他们需要自己跑一次 `npm install`。

## 运行说明

> **重要**：首次运行前需配置 API Key，否则 AI 对话不可用。
> 1. 注册 [DeepSeek](https://platform.deepseek.com) 获取免费 API Key
> 2. 编辑 `.env` 文件，替换 `LLM_API_KEY` 的值
> 3. `npm install && npm start`

### 方式一：开发模式
```bash
# 安装依赖
npm install

# 启动开发服务器
npm run dev

# 浏览器访问
http://localhost:3000
```

### 方式二：生产模式
```bash
npm install
npm run build
npm start
# 访问 http://localhost:4173
```

### 方式三：便携版（无需安装 Node.js）
```
双击 start-portable.bat
自动打开浏览器 → http://localhost:4173
```

## 使用指南

### 界面操作

进入后是一个 3D 音频可视化空间，界面尽量保持干净，功能通过侧边栏呼出。

**打开侧边栏（两种方式）：**
- **鼠标靠左** — 把鼠标滑到屏幕最左边，侧边栏自动弹出
- **点击左上角 "LHxHL."** — 直接点击也能打开

**关闭侧边栏：**
- 点击侧边栏以外的任意空白区域即可关闭

### 侧边栏功能一览

| 按钮 | 功能 |
|------|------|
| 可视化 | 关闭所有面板，回到纯 3D 视图 |
| 设置 | 调整脉冲特效、流星、地面 EQ、主题颜色、网易云 Cookie 等 |
| 聊天 💬 | 打开 AI 对话面板（需摄像头 + 麦克风权限） |
| 🧠 历程 | 个人历程分析，AI 生成深度心理学报告 |
| 📊 记录 | 情绪日记，自动记录每次对话的情绪变化 |
| 聊天风格 | 切换 AI 风格：温柔陪伴 / 理性分析 / 犀利点醒 / 幽默调侃 |
| 👤 用户 | 注册/登录账号 |
| 采集 | 捕获系统音频输出，用电脑上播放的音乐驱动 3D 画面 |
| 全屏 | 进入/退出全屏模式 |

### 快捷键

| 按键 | 功能 |
|------|------|
| 空格 | 播放 / 暂停 |
| 拖拽音频文件到窗口 | 直接播放本地音乐 |

### 播放器

右下角显示当前播放曲目和播放器控件。点击曲目右上角的调色板图标可以切换主题颜色。

---

## 环境要求

- Node.js 18+（生产模式）
- Windows 10/11（便携版已内置 Node.js）
- 摄像头（表情识别需要）
- DeepSeek API Key（配置在 .env 文件中）

## 配置

编辑 `.env` 文件：
```
LLM_API_KEY=你的DeepSeek API密钥
LLM_BASE_URL=https://api.deepseek.com
LLM_MODEL=deepseek-chat
```

## 项目结构
```
├── src/                    # React 前端源码
│   ├── components/
│   │   ├── Chat/           # 聊天、摄像头、历程分析、日记
│   │   ├── UI/             # 侧边栏界面
│   │   └── AudioVisualizer/# 3D 音频可视化
│   ├── lib/                # 音频引擎、主题系统
│   └── App.tsx             # 主入口
├── public/models/          # face-api 预训练模型
├── local-server.mjs        # Express 后端（API 路由）
├── vite.config.ts          # 开发配置 + API 中间件
└── package.json            # 依赖配置
```
## 常见问题 (FAQ)

### 表情识别不准确怎么办？
确保面部光照充足、正对摄像头。目前模型在侧脸和暗光下准确率会下降，建议在自然光环境下使用。

### 如何切换 AI 对话风格？
打开侧边栏 → 点击"聊天风格"按钮 → 选择温柔陪伴 / 理性分析 / 犀利点醒 / 幽默调侃。切换后立即生效。

### API Key 从哪里获取？
1. 访问 [DeepSeek 开放平台](https://platform.deepseek.com)
2. 注册账号 → API Keys → 创建新的 API Key
3. 复制 Key 到 `.env` 文件的 `LLM_API_KEY=` 后面

### 端口被占用怎么办？
编辑 `.env` 文件，修改 `PORT=4173` 为其他端口（如 `PORT=8080`），然后重启服务。

### 数据存储在哪里？
- 聊天记录、用户信息存储在浏览器 localStorage
- 播放列表、用户账号存储在 `data/` 目录（JSON 文件）
- 不会上传任何用户数据到云端

## 开源声明

- face-api.js（@vladmandic/face-api）：MIT License，用于浏览器端人脸表情识别
- Sonic Topography 3D 可视化引擎：仅供学习使用，已标注来源并深度二次开发
- React Three Fiber / Three.js：MIT License
- 本项目中 AI 辅助编程工具（Claude）用于代码生成与调试，已在各核心模块注释中标注
