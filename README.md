# UESTC.ts

`@lumine2024/uestc-ts` · [MIT + NO CLAUDE (MITNC-1.0)](./LICENSE)

在 Electron 主进程中查询本人的电子科技大学课表、排考、成绩、选课平台和培养计划完成情况。SDK 只使用 Node 内置模块与宿主 Electron，无需 Python、Edge、浏览器插件或桌面自动化。开发环境实测 Windows、Node 24、Electron 45.8.2。独立示例需要安装 Electron，首次安装时会下载浏览器内核。

## 本地运行

在项目目录放置 .env，字段见 .env.example。请保管好明文凭据和 .local 中的浏览器会话。使用 Node 22.12 或更高版本。首次安装运行 npm ci，已有依赖时直接运行以下任一命令。

~~~powershell
npm start
npm start -- 2026-2027-1
npm start -- 2026-2027-1 --details
npm start -- 2026-2027-2 --plan --elect
~~~

默认只显示学期和数量。--details 会在本机终端打印个人明细和加权平均分。--plan 读取计划完成情况，--elect 依次读取三个选课平台；两者配合 --details 可打印计划分组或已选课程。程序在需要时显示学校验证页。完成验证后进入教务课程管理，确认能读取学期控件再隐藏窗口。手动关闭认证窗口取消本次登录。会话有效时可以全程隐藏。空白、超时、表头变动等无法核验的情况会报错，请勿当成 0 条记录。

## Agent 接入

在宿主项目目录中从 GitHub 安装，npm 会通过 `prepare` 编译 TypeScript。

~~~sh
npm install "git+https://github.com/Lumine2024/UESTC.ts.git#v0.1.1"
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
const platforms = await tools.getElectionPlatforms()
const elections = await tools.getElections()
const plan = await tools.getPlanCompletion()

// 在插件停用时调用
await sdk.close()
~~~

每个账号使用独立实例和独立的 partition。同一实例串行执行查询，避免学期互相覆盖。切换账号时应更换分区，已登录的会话会优先复用。不要把 login() 放进每次查询前，也不要为每次查询新建实例；学校会限制频繁登录。只把工具函数和必要字段交给模型，避免向日志输出明细。

| SDK 方法 | 作用 |
| --- | --- |
| login() | 优先复用有效会话。可传入 {studentId,password}。默认读取工作目录 .env，缺少字段时使用同名环境变量。无凭据可手动登录 |
| getCurrentSemester() | 教务页面默认学期，可能随校方设置或最近查询变化 |
| getSemesters() / getSemesterIds() | 可选学期数组 / 学期到学校编号的映射 |
| getTimetable(semester?) | records 为课程明细，grid 为含表头的周课表，合并节次展开 |
| getExams(semester?) | records 含日期、安排、地点、座位号等，examType 为页面默认考试类型 |
| getGrades(semester?) | records 使用学校原始中文表头。weightedAverage 按学分计算，可传过滤函数，忽略非数字成绩与无效学分，无可用分数返回 null |
| getElectionPlatforms() | 读取 stdElectCourse.action 上的 A/B/C 平台、轮次、选课与退课开放时间 |
| getElection(profileId) | 读取一个平台的培养计划分组、可选课程、已选课程、权重、容量、上课与考试安排 |
| getElections() | 依次读取当前页面列出的全部选课平台 |
| getPlanCompletion() | 读取 myPlanCompl.action 的学籍摘要、GPA、审核结果、培养计划分组和课程完成情况 |
| close() | 释放窗口并停用实例，不注销学校账号 |

省略学期时使用页面默认值。课程管理页面可能保存最近的查询学期，自动任务建议指定学期。SDK 通过浏览器内部请求获取学期列表，通过学校表单查询，只读解析结果表。createTools 返回 getCurrentSemester、getSemesters、三种学期查询函数、getElectionPlatforms、getElection、getElections 和 getPlanCompletion。学期查询工具接收 {semester?: string}，getElection 接收 {profileId: number}。

登录等待默认 5 分钟，idleMs 默认 300000，空闲后销毁窗口，下一次调用重新建立窗口。可用 loginTimeoutMs 和 idleMs 调整，idleMs 设为 0 停用空闲回收。默认分区 persist:uestc-ts 位于宿主 userData，独立示例使用项目下 .local。会话有效期由学校决定。遇到学校登录频率限制时，SDK 会直接抛出页面提示，不继续反复尝试。

## 选课与计划完成情况

这两个功能是只读的。SDK 只读取教务页面已经加载的数据，不提交选课、退课或权重修改，也不点击确认按钮。字段直接对应学校页面：`lessons` 中的 `elected`、`weight`、`seats`、`revertCount`、`arrange`、`examArrange` 分别来自已选标记、权重输入框、人数统计、剩余量、上课安排和考试安排；`groups` 来自页面“培养计划”分组表；`selectedIds` 是当前已选课程的内部编号。

~~~ts
const platforms = await tools.getElectionPlatforms()
for (const p of platforms)
  console.log(p.platform, p.title, p.electOpen, p.withdrawOpen)

const a = await tools.getElection(platforms[0].id) // 页面列出的第一个平台
console.log(a.summary.electedCredits, a.selectedIds.length)
console.table(a.lessons.filter(l => l.elected))

const plan = await tools.getPlanCompletion()
console.log(plan.summary.requiredCredits, plan.summary.earnedCredits, plan.summary.gpa)
console.table(plan.groups)
~~~

选课页面使用“权重值”时，`cash` 给出当前账号 A/B/C 各平台剩余权重，`weight` 给出每门已选课程的最新权重。平台编号随学期变化，应从 `getElectionPlatforms()` 获取，不要写死。三个平台的已选列表是当前账号的已选课程集合，B/C 平台的 `selectedIds` 可能包含 A 平台已选课程，不能据此判断课程属于哪个平台；`summary.electedCredits` 在页面未给出合计时按已选课程学分求和。`seats` 保留学校返回的 `sc/lc/coc/ac/bc/cc` 原始计数；`getElection` 不对剩余名额做二次推断。`getElections()` 会依次进入页面列出的全部平台，选课高峰期可能较慢；只需要一个平台时用 `getElection(profileId)`。`getElectionPlatforms()` 只读取平台索引，不进入选课界面。

计划完成情况以个人培养方案为准，`summary.requiredCredits` 和 `groups` 中的各级要求学分构成该生的毕业目标（毕业要求）。页面注明“该完成情况，不作为最终审核结果”，因此 `summary.auditResult`、`summary.aestheticResult` 和 `groups[].passed` 都应视为学校当前计算值，而不是 SDK 生成的结论。`groups` 保留了层级关系和“所有子项均应满足要求/至少一项满足要求”的要求模式，`courses` 保留每门课的在读状态和备注。

### 选课规则（2026-2027-2 学期通知摘要）

学校本科生选课分三个轮次，本学期进行第一轮和第二轮，下学期开学后进行第三轮退补选。第一轮是权重法选课，第二轮是网上补选（先选先得），第三轮用于退补选。

- 所有课程均由学生在教务系统自主选择。未完成学期注册、未完成学生评教的学生无法进入选课。
- 第一轮权重选课应对所有必修课程投放权重；权重选课期间任何时段选择课程都一样，截止前可以修改。页面显示各平台独立权重余额，本次抓取时 A/B/C 初始余额各为 100。
- A 平台为专业计划内课程，B 平台为公共可选课程，C 平台为跨专业开放课程。
- 第二轮按年级分别开通，采用先选先得；不要在其他年级的时段登录选课。
- 系统会判定上课时间冲突和考试时间冲突。
- 选课期间选中的课程可以退课并重新选择；未安排时间地点的课程不在课表显示，仅在下方选课列表展示。
- 学校通知建议每学期一般不超过 32 学分，并要求选课后及时查看课表下方的选课列表。

学校通知会逐学期更新，以上规则摘自当学期通知，请以教务处最新通知为准。参考：[关于2026-2027-2学期本科生选课工作的通知](https://www.jwc.uestc.edu.cn/info/1125/24624.htm)、[选课指南](https://www.jwc.uestc.edu.cn/rdgz/xkzn.htm)。

## 许可

本项目采用 [MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE)，标识为 `LicenseRef-MITNC-1.0`。使用和再分发前请阅读许可全文，尤其是第 1 节的通知与传递要求和第 2 节的排除条款。
