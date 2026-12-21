# UESTC.ts

`@lumine2024/uestc-ts` · [MIT + NO CLAUDE (MITNC-1.0)](./LICENSE)

在 Electron 主进程中查询本人的电子科技大学课表、排考和成绩。SDK 只使用 Node 内置模块与宿主 Electron，无需 Python、Edge、浏览器插件或桌面自动化。开发环境实测 Windows、Node 24、Electron 45.8.2。独立示例需要安装 Electron，首次安装时会下载浏览器内核。

## 本地运行

在项目目录放置 .env，字段见 .env.example。请保管好明文凭据和 .local 中的浏览器会话。使用 Node 22.12 或更高版本。首次安装运行 npm ci，已有依赖时直接运行以下任一命令。

~~~powershell
npm start
npm start -- 2026-2027-1
npm start -- 2026-2027-1 --details
~~~

默认只显示学期和数量。--details 会在本机终端打印个人明细和加权平均分。程序在需要时显示学校验证页。完成验证后进入教务课程管理，确认能读取学期控件再隐藏窗口。手动关闭认证窗口取消本次登录。会话有效时可以全程隐藏。空白、超时、表头变动等无法核验的情况会报错，请勿当成 0 条记录。

## Agent 接入

在宿主项目目录中从 GitHub 安装，npm 会通过 `prepare` 编译 TypeScript。

~~~sh
npm install "git+https://github.com/Lumine2024/UESTC.ts.git#v0.1.0"
~~~

宿主必须能在 Electron 主进程访问 `BrowserWindow` 和 `session`。纯 Node worker 或渲染进程应通过宿主提供的 IPC 调用下列只读函数。请在宿主打包器中将 `electron` 和 `@lumine2024/uestc-ts` 设为外部模块，保留 SDK 内自包含的浏览器函数。

~~~ts
import { app } from "electron"
import { UESTC, createTools, weightedAverage } from "@lumine2024/uestc-ts"

await app.whenReady()
const sdk = new UESTC() // 默认读取宿主工作目录下的 .env
const tools = createTools(sdk)

// 注册 tools 中的函数到宿主工具表。查询会自动登录。
const { records, grid } = await tools.getTimetable({ semester: "2026-2027-1" })
const exams = await tools.getExams({ semester: "2026-2027-1" })
const grades = await tools.getGrades({ semester: "2026-2027-1" })
const mean = weightedAverage(grades.records, r => !r["课程类别"]?.includes("选修"))

// 在插件停用时调用
await sdk.close()
~~~

每个账号使用独立实例和独立的 partition。同一实例串行执行查询，避免学期互相覆盖。切换账号时应更换分区，已登录的会话会优先复用。只把工具函数和必要字段交给模型，避免向日志输出明细。

| SDK 方法 | 作用 |
| --- | --- |
| login() | 优先复用有效会话。可传入 {studentId,password}。默认读取工作目录 .env，缺少字段时使用同名环境变量。无凭据可手动登录 |
| getCurrentSemester() | 教务页面默认学期，可能随校方设置或最近查询变化 |
| getSemesters() / getSemesterIds() | 可选学期数组 / 学期到学校编号的映射 |
| getTimetable(semester?) | records 为课程明细，grid 为含表头的周课表，合并节次展开 |
| getExams(semester?) | records 含日期、安排、地点、座位号等，examType 为页面默认考试类型 |
| getGrades(semester?) | records 使用学校原始中文表头。weightedAverage 按学分计算，可传过滤函数，忽略非数字成绩与无效学分，无可用分数返回 null |
| close() | 释放窗口并停用实例，不注销学校账号 |

省略学期时使用页面默认值。课程管理页面可能保存最近的查询学期，自动任务建议指定学期。SDK 通过浏览器内部请求获取学期列表，通过学校表单查询，只读解析结果表。createTools 返回 getCurrentSemester、getSemesters 和三种查询函数。查询工具接收 {semester?: string}。

登录等待默认 5 分钟，idleMs 默认 300000，空闲后销毁窗口，下一次调用重新建立窗口。可用 loginTimeoutMs 和 idleMs 调整，idleMs 设为 0 停用空闲回收。默认分区 persist:uestc-ts 位于宿主 userData，独立示例使用项目下 .local。会话有效期由学校决定。

## 许可

本项目采用 [MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE)，标识为 `LicenseRef-MITNC-1.0`。使用和再分发前请阅读许可全文，尤其是第 1 节的通知与传递要求和第 2 节的排除条款。
