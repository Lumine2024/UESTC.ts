import { app } from "electron";
import { UESTC, weightedAverage } from "./index";
import { resolve } from "node:path";
import { mkdirSync } from "node:fs";

const dir = resolve(".local");
mkdirSync(dir, { recursive: true });
app.setPath("userData", dir);
app.on("window-all-closed", () => {});
async function main() {
  const sdk = new UESTC();
  try {
    const args = process.argv.slice(2);
    const term = args.find((x) => /^\d{4}-\d{4}-\d+$/.test(x));
    const flags = ["--details", "--plan", "--elect"];
    if (args.some((x) => x !== term && !flags.includes(x)))
      throw Error("请输入 YYYY-YYYY-N 格式的学期");
    await sdk.login();
    console.log("教务系统登录成功");
    const current = await sdk.getCurrentSemester();
    console.log("页面默认学期", current);
    console.log("可选学期", await sdk.getSemesters());
    for (const method of ["getTimetable", "getExams", "getGrades"] as const) {
      try {
        const data = await sdk[method](term ?? current ?? undefined);
        console.log(method, data.semester, data.records.length, "条记录");
        if (args.includes("--details")) {
          console.table(data.records);
          if (method === "getGrades")
            console.log("加权平均分", weightedAverage(data.records));
        }
      } catch (err) {
        console.error(method, err instanceof Error ? err.message : "查询失败");
        process.exitCode = 1;
      }
    }
    if (args.includes("--plan")) {
      try {
        const plan = await sdk.getPlanCompletion();
        console.log(
          "计划完成情况",
          plan.summary.requiredCredits,
          "/",
          plan.summary.earnedCredits,
          "GPA",
          plan.summary.gpa,
          plan.summary.auditResult,
        );
        console.log(
          "计划子项",
          plan.groups.length,
          "课程",
          plan.courses.length,
        );
        if (args.includes("--details")) console.table(plan.groups);
      } catch (err) {
        console.error(
          "getPlanCompletion",
          err instanceof Error ? err.message : "查询失败",
        );
        process.exitCode = 1;
      }
    }
    if (args.includes("--elect")) {
      try {
        const elections = await sdk.getElections();
        for (const data of elections) {
          console.log(
            "选课平台",
            data.platform.platform,
            data.platform.title,
            "已选",
            data.selectedIds.length,
            "可选",
            data.lessons.length,
          );
          if (args.includes("--details"))
            console.table(data.lessons.filter((lesson) => lesson.elected));
        }
      } catch (err) {
        console.error(
          "getElections",
          err instanceof Error ? err.message : "查询失败",
        );
        process.exitCode = 1;
      }
    }
  } finally {
    await sdk.close();
  }
}
app
  .whenReady()
  .then(main)
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => app.exit(process.exitCode ? 1 : 0));
