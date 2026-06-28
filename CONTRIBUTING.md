# 参与贡献指南

感谢你对 SoulScape 灵境的关注！欢迎提交 Issue、PR 或参与讨论。

## 开发环境搭建

1. Fork 本仓库并 Clone 到本地
2. `npm install` 安装依赖
3. 复制 `.env.example` 为 `.env`，填入 DeepSeek API Key
4. `npm run dev` 启动开发服务器

## 分支管理

| 分支 | 用途 |
|------|------|
| `master` | 稳定版本，可随时部署 |
| `dev` | 开发分支，最新代码 |
| `feature/*` | 功能分支，完成后合并到 dev |
| `fix/*` | 修复分支 |

## 提交规范

使用语义化提交信息：

```
feat: 新功能
fix: 修复 bug
docs: 文档更新
style: 代码格式（不影响功能）
refactor: 重构
perf: 性能优化
test: 测试相关
chore: 构建/工具链
```

## 代码风格

- 使用 TypeScript 严格模式
- 组件文件使用 PascalCase 命名
- 工具函数使用 camelCase 命名
- 提交前运行 `npm run lint` 确保无类型错误

## 如何贡献

1. 从 `dev` 分支创建功能分支
2. 完成开发并本地测试
3. 提交 PR 到 `dev` 分支
4. 代码审查通过后合并

## 联系我们

- Gitee Issues: https://gitee.com/godslittleancestor/soulscape/issues
- 讨论区: https://gitee.com/godslittleancestor/soulscape
