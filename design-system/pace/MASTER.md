# Pace Design System v2 — "找到你的节奏"

> 这份文档是 Pace 前端 UI 的唯一视觉来源。所有页面/组件必须复用这里的 token、组件与色彩语义；
> 禁止在页面里写零散的 `text-blue-500`、`bg-gray-50`、emoji 图标。
> 旧的 `doc/ui_style.md` (v1) 已归档为历史参考。

## 1. 设计方向

- **关键词**：活泼、轻盈、聚焦、有节奏感、低摩擦。
- **风格**：Soft UI + Vibrant blocks。大圆角卡片、柔和彩色底、鲜明的小面积强调色、轻微弹性动效。
- **不做**：儿童化玩具风、重拟物、满屏渐变、彩色背景上的低对比文字、emoji 作为结构性图标。
- **页面节奏**：每个页面 = ①彩色 PageHeader ②一到两个主视觉区（Hero/统计）③内容分区（SectionHeading + 卡片）④可操作空状态。

## 2. 色彩 Token（Tailwind 可直接用）

| 用途 | token / class | 值 |
| :--- | :--- | :--- |
| 画布 | `bg-background` | `#F4F6FC` + 全屏柔光渐变 |
| 卡片 | `bg-card` / `text-card-foreground` | `#FFFFFF` / `#1A2140` |
| 正文 | `text-foreground` | `#1A2140` |
| 次要文字 | `text-muted-foreground` | `#666E8C` |
| 分隔线 | `border-border` | `#E6E9F5` |
| 主色（今天/专注） | `bg-primary` `text-primary` `bg-primary-soft` `text-primary-strong` | `#4F5BF7` / `#ECEEFF` / `#3C45DA` |
| 珊瑚（收集箱/能量） | `bg-accent` `bg-coral-soft` `text-accent-strong` | `#FF6B4A` / `#FFF0EB` / `#CF4527` |
| 薄荷（成功/习惯） | `bg-mint` `bg-mint-soft` `text-mint-strong` | `#10C9A7` / `#E5FBF5` / `#067D68` |
| 阳光（警告/洞察） | `bg-sun` `bg-sun-soft` `text-sun-strong` | `#F5A623` / `#FFF6E4` / `#9A5500` |
| 葡萄（目标/洞察） | `bg-grape` `bg-grape-soft` `text-grape-strong` | `#8B5CF6` / `#F2EDFF` / `#6337D4` |
| 天空（信息/指南） | `bg-sky` `bg-sky-soft` `text-sky-strong` | `#38A8F8` / `#E8F5FF` / `#0868AD` |
| 危险 | `bg-destructive` `bg-destructive-soft` `text-destructive` | `#D93A40` / `#FFEBEC` |

**规则**
- 大面积底色只用 `background` / `card` / `*-soft`；实心色仅用于按钮、进度、图标胶囊等小面积。
- 深色文字优先用 `*-strong`，保证 4.5:1；不要用 `text-mint` 这类高亮色写正文。
- 功能色必须同时有图标或文字，不能只靠颜色表达状态。

## 3. 功能域色彩映射

| 页面 | tone | 主色 |
| :--- | :--- | :--- |
| 今天 | `primary` | 蓝紫 |
| 收集箱 | `coral` | 珊瑚 |
| 目标 | `grape` | 葡萄紫 |
| 习惯 | `mint` | 薄荷 |
| 洞察 | `sun` | 阳光橙 |
| 指南 | `sky` | 天空蓝 |
| 设置 | `slate` | 中性 |

从 `@/lib/tones` 取 `TONE[tone]`，不要自己拼 class。`TONE[tone]` 提供：
`chip`（图标胶囊）、`solid`（实心按钮/进度）、`soft`、`softText`、`border`、`gradient`（`from-x to-y`）、`text`、`stroke`（SVG 颜色）。

## 4. 字体与排版

- 标题/数字/品牌：`font-display`（Nunito，800/900）。
- 正文：默认 `font-sans`（DM Sans + PingFang SC）。
- 数字一律 `tabular-nums`。
- 字号：页面标题 `text-2xl sm:text-[28px]`，区块标题 `text-base font-extrabold`，正文 `text-sm`，辅助 `text-xs` / `text-[11px]`，最小不低于 11px（仅辅助标签）。
- 行高：正文 `leading-relaxed`，标题 `tracking-tight`。

## 5. 圆角 / 阴影 / 间距 / 动效

- 卡片：`rounded-[22px]`；大区块 `rounded-[24px]`；按钮/输入：`rounded-xl`；胶囊：`rounded-full`。
- 阴影：卡片 `shadow-soft`；浮层/下拉/抽屉 `shadow-lift`；主按钮 `shadow-glow`（仅主 CTA 和品牌 logo）。
- 间距：4 的倍数；卡片内 `p-4`/`p-5`；区块间距 `space-y-6`（移动）/`space-y-8`（桌面）。
- 动效：`animate-rise`（入场）、`animate-pop`、`animate-breathe`（运行中计时）、`animate-bob`；列表可加 `stagger-children`。时长 200–450ms，`prefers-reduced-motion` 已全局关闭。
- 禁止 `transition-all` 用在布局属性上；hover 只改颜色/阴影/`-translate-y-0.5`。

## 6. 组件库（优先复用）

来自 `@/components/ui/*`：

- `Button`：variant = default | secondary | outline | ghost | soft | success | warning | destructive | destructive-soft | link；size = default(40) | sm(36) | lg(48) | icon(40)。主 CTA 每屏最多一个。
- `Card` / `CardHeader` / `CardTitle` / `CardContent` / `CardFooter`。
- `Badge`：variant = primary | mint | sun | grape | coral | sky | destructive | neutral | outline。
- `ProgressRing`：`<ProgressRing value={72} size={120} color="var(--primary)">`，children 放数字。
- `Skeleton`：加载骨架。
- `Dialog` / `Sheet` / `Tabs` / `DropdownMenu` / `Input` / `Textarea` / `Label`：已统一风格。

来自 `@/components/app/*`：

- `PageHeader`：`<PageHeader icon={Inbox} tone="coral" title="收集箱" subtitle="..." actions={...} />`
- `SectionHeading`：`<SectionHeading title="待办" count={n} toneClass="bg-primary" action={...} />`
- `StatCard`：icon / tone / label / value / hint / progress。
- `EmptyState`：icon / tone / title / description / action。

## 7. 图标

- 统一 Lucide（`lucide-react`），线性风格，默认 `size-4`，区块标题 `size-4`，图标胶囊 `size-[18px]`。
- **禁止 emoji 作为图标**（`⭐ ⚡ 🔥 📭 🎉` 等）。星级用 `Star`（filled 用 `fill-current`），火花用 `Zap`，完成用 `CheckCircle2`，夜晚用 `Moon`。
- 纯装饰图标加 `aria-hidden="true"`；仅图标按钮必须 `aria-label`。

## 8. 响应式

- 断点：`base(390) / sm(640) / md(768) / lg(1024) / xl(1280)`。
- 移动端：底部导航高 16 + safe-area；页面底部留 `pb-28`；触控目标 ≥44×44（图标按钮用 `size-10` 或 `size-11`）。
- 卡片内多列布局必须 `min-w-0` + `truncate/line-clamp-*`，操作区 `shrink-0`，禁止标题被挤成逐字换行。
- 桌面端：内容最大宽 1180px，页面 `md:px-8`。
- 表格/图表：移动端可横向滚动但不得整页横向滚动。

## 9. 状态与反馈

- 加载：优先 `Skeleton` 骨架（列表/卡片），不要一行灰字。
- 空状态：`EmptyState` + 明确 CTA。
- 错误：说明原因 + 恢复路径（重试/返回）。
- 危险操作：`destructive` 样式 + 二次确认；与主操作拉开距离。
- 成功：轻量 toast/内联反馈或文案 + `CheckCircle2`，不打断操作。

## 10. 可访问性底线

- 正文对比度 ≥4.5:1；大字号/图标 ≥3:1。
- 所有交互元素有可见 `focus-visible` 环（组件已内置）。
- 图标按钮有 `aria-label`；导航当前项 `aria-current="page"`。
- 弹窗可 Esc 关闭、焦点可见；表单错误靠近字段。
- 尊重 `prefers-reduced-motion`（globals.css 已处理）。

## 11. 文件所有权（并行开发约定）

| Owner | 文件 |
| :--- | :--- |
| Lead | `globals.css`、`layout.tsx`、`ui/*`、`components/app/*`、`Sidebar`、`MobileNav`、`MobileTopBar`、`WeeklyStrip`、`AddTaskDialog`、`ConfirmDialog`、`TaskDetailWorkbench`、`TaskEditorSheet`、`app/page.tsx`（今天） |
| Inbox/Habits | `app/inbox/page.tsx`、`app/habits/page.tsx`、`HabitEditorDialog`、`HabitInsightSheet` |
| Goals | `app/goals/page.tsx`、`app/goals/[id]/page.tsx`、`components/goals/*` |
| Insights/Settings/Guide | `app/insights/page.tsx`、`app/settings/page.tsx`、`app/guide/page.tsx`、`DailyTimeline`、`MarkdownViewer` |

**不要修改**：`src/services/**`、`src/lib/db.ts`、`src/lib/types.ts`、其他 owner 的文件。功能行为（数据流、状态机、文案含义）保持不变，只做呈现层升级。

## 12. 视觉验收

1. 页面在 1440×960 与 390×844 下无横向滚动、无文字逐字换行。
2. 所有交互有 hover/active/focus 状态；主 CTA 唯一且明显。
3. 无 emoji 图标、无零散 tailwind 调色板色值（`gray-*`、`blue-*`、`emerald-*` 等尽量清零）。
4. 空数据/加载/错误三态齐全。
5. 运行 `npx eslint <改动文件>` 无新增 error；截图脚本见任务说明。