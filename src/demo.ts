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
    if (args.some((x) => x !== "--details" && x !== term))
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
