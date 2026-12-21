// These functions run in Chromium. Keep them self-contained and pass only data.
export type Kind = "courses" | "exams" | "grades";
export function extract(kind: Kind) {
  if (location.origin !== "https://eams.uestc.edu.cn") return null;
  const tables = [...document.querySelectorAll("table")].filter(
    (t) => !t.dataset.uestcOld && !t.querySelector("table") && t.rows.length,
  );
  const grid = (table: HTMLTableElement) => {
    const result: string[][] = [];
    for (const [i, row] of [...table.rows].entries()) {
      result[i] ??= [];
      let j = 0;
      for (const c of row.cells) {
        while (result[i][j] !== undefined) j++;
        for (let y = 0; y < c.rowSpan; y++) {
          result[i + y] ??= [];
          for (let x = 0; x < c.colSpan; x++)
            result[i + y][j + x] = c.innerText.trim();
        }
        j += c.colSpan;
      }
    }
    return result;
  };
  const data = tables.map(grid);
  const target = data.find((rows) =>
    rows.some(
      (r) =>
        r.includes("课程名称") &&
        r.some((h) =>
          kind === "courses"
            ? h === "课程代码"
            : kind === "exams"
              ? h === "考试日期"
              : h.includes("成绩"),
        ),
    ),
  );
  if (!target) return null;
  const index = target.findIndex((r) => r.includes("课程名称"));
  const headers = target[index];
  const records = target
    .slice(index + 1)
    .filter((r) => r[headers.indexOf("课程名称")] && new Set(r).size > 1)
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ""])));
  const weekly = data.find((rows) => rows[0]?.includes("星期一"));
  if (kind === "courses" && !weekly) return null;
  return {
    records,
    grid: weekly ?? [],
    examType:
      kind === "exams"
        ? document.querySelector("select")?.selectedOptions[0]?.text.trim()
        : undefined,
  };
}

export function readPage() {
  const field = document.querySelector<HTMLInputElement>(
    'input[id$="Semester"],input[placeholder="学年学期"]',
  );
  const term = field?.value.match(/(\d{4}-\d{4})学年(\d+)学期/);
  return { semester: term ? term[1] + "-" + term[2] : null, ready: !!field };
}
export async function calendar() {
  if (location.origin !== "https://eams.uestc.edu.cn")
    throw Error("需重新登录");
  const r = await fetch("/eams/dataQuery.action", {
    method: "POST",
    body: new URLSearchParams({ dataType: "semesterCalendar" }),
    signal: AbortSignal.timeout(12000),
  });
  if (r.status !== 200) return [];
  const text = await r.text();
  const items = [];
  for (const match of text.matchAll(
    /\{id:(\d+),schoolYear:"(\d{4}-\d{4})",name:"(\d+)"\}/g,
  )) {
    items.push({ semester: match[2] + "-" + match[3], id: match[1] });
  }
  return items;
}
export function submit(id: string, semester: string) {
  const field = document.querySelector<HTMLInputElement>(
    'input[name="semester.id"]',
  );
  const label = document.querySelector<HTMLInputElement>(
    'input[id$="Semester"],input[placeholder="学年学期"]',
  );
  if (!field || !label || location.origin !== "https://eams.uestc.edu.cn")
    return false;
  field.value = id;
  label.value = semester.slice(0, 9) + "学年" + semester.slice(10) + "学期";
  const btn = [
    ...document.querySelectorAll<HTMLInputElement>(
      "button,input[type=button],input[type=submit]",
    ),
  ].find((b) => /^切换(学期)?$/.test((b.innerText || b.value || "").trim()));
  if (!btn) return false;
  document.querySelectorAll("table").forEach((t) => {
    if (t.querySelector("th")) t.dataset.uestcOld = "1";
  });
  btn.click();
  return true;
}
