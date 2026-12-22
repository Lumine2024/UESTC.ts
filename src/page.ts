// These functions run in Chromium. Keep them self-contained and pass only data.
export type Kind = "courses" | "exams" | "grades";
export type ElectionPlatform = {
  id: number;
  title: string;
  semester: string | null;
  round: string | null;
  platform: string | null;
  platformName: string | null;
  release: string | null;
  electOpen: string | null;
  withdrawOpen: string | null;
  note: string | null;
  href: string | null;
};
export type ElectionSeat = {
  sc: number;
  lc: number;
  coc: number;
  ac: number;
  bc: number;
  cc: number;
};
export type ElectionLesson = {
  id: number | null;
  no: string;
  name: string;
  code: string;
  credits: number;
  courseId: number | null;
  courseTypeId: number | null;
  courseTypeName: string;
  courseTypeCode: string;
  teachers: string;
  campusName: string;
  remark: string;
  electCourseRemark: string;
  examArrange: string;
  scheduled: boolean;
  period: number | null;
  weekHour: number | null;
  startWeek: number | null;
  endWeek: number | null;
  revertCount: number | null;
  withdrawable: boolean;
  crossCollege: boolean;
  isRestudy: boolean;
  elected: boolean;
  weight: number | null;
  seats: ElectionSeat | null;
  arrange: {
    weekDay: number | null;
    startUnit: number | null;
    endUnit: number | null;
    weekStateText: string;
    rooms: string;
  }[];
};
export type ElectionGroup = {
  id: string;
  parent: string | null;
  level: number | null;
  courseTypeId: number | null;
  name: string;
  requiredCredits: number | null;
  earnedCredits: number | null;
  electedCredits: number | null;
  inProgressCredits: number | null;
  courses: { code: string; name: string }[];
};
export type ElectionPage = {
  profileId: number | null;
  isAB: boolean;
  isC: boolean;
  cash: Record<string, number | null>;
  summary: {
    earnedCredits: number | null;
    electedCredits: number | null;
    inProgressCredits: number | null;
  };
  groups: ElectionGroup[];
  selectedIds: number[];
  lessons: ElectionLesson[];
};
export type PlanGroup = {
  id: string;
  parent: string | null;
  depth: number;
  name: string;
  requirement: string | null;
  requirementMode: "all" | "any" | null;
  credits: number | null;
  completedCredits: number | null;
  remainingCredits: number | null;
  passed: string;
  remark: string;
  satisfied: boolean | null;
};
export type PlanCourse = {
  group: string | null;
  index: string;
  code: string;
  name: string;
  credits: number | null;
  completedCredits: number | null;
  score: string;
  passed: string;
  remark: string;
};
export type PlanCompletion = {
  info: Record<string, string>;
  summary: {
    requiredCredits: number | null;
    earnedCredits: number | null;
    remainingCredits: number | null;
    gpa: number | null;
    auditResult: string;
    aestheticResult: string;
    auditTime: string;
  };
  groups: PlanGroup[];
  courses: PlanCourse[];
};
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
/** Read the three election platforms shown on stdElectCourse.action. */
export function readElectIndex(): { profiles: ElectionPlatform[] } | null {
  if (location.origin !== "https://eams.uestc.edu.cn") return null;
  const sections = [
    ...document.querySelectorAll<HTMLElement>('[id^="electIndexNotice"]'),
  ].filter((el) => /^electIndexNotice\d+$/.test(el.id));
  if (!sections.length && !document.querySelector(".toolbar-title"))
    return null;
  const clean = (value: string) => value.replace(/\s+/g, " ").trim();
  const profiles: ElectionPlatform[] = sections.map((section) => {
    const title = clean(section.querySelector("h2")?.textContent ?? "");
    const text = clean(section.textContent ?? "");
    const anchor = [
      ...section.querySelectorAll<HTMLAnchorElement>("a[href]"),
    ].find((a) => /electionProfile\.id=\d+/.test(a.getAttribute("href") ?? ""));
    const id = anchor?.getAttribute("href")?.match(/electionProfile\.id=(\d+)/);
    const term = title.match(/(\d{4}-\d{4})\s*学年\s*(\d+)\s*学期/);
    const round = title.match(/第([一二三四五六七八九十百\d]+)轮/);
    const platform = title.match(/([A-Za-z])平台/);
    const platformName = title.match(/[A-Za-z]平台\s*[（(]([^）)]+)[）)]/);
    const times = text.match(
      /选课开放时间[:：]\s*(.*?)\s*退课开放时间[:：]\s*(.*?)(?:\s*权重法|\s*$)/,
    );
    const release = text.match(/第[^轮]+轮将于(.*?)开放/);
    const note = text.match(/权重法选课[^。]*。?/);
    return {
      id: Number(id?.[1]),
      title,
      semester: term ? term[1] + "-" + term[2] : null,
      round: round?.[1] ?? null,
      platform: platform?.[1]?.toUpperCase() ?? null,
      platformName: platformName?.[1] ?? null,
      release: release?.[1]?.trim() ?? null,
      electOpen: times?.[1]?.trim() ?? null,
      withdrawOpen: times?.[2]?.trim() ?? null,
      note: note?.[0]?.trim() ?? null,
      href: anchor?.href ?? null,
    };
  });
  return { profiles };
}

/** Read the live course-selection grid, selected lessons and their weights. */
export function readElection(): ElectionPage | null {
  if (location.origin !== "https://eams.uestc.edu.cn") return null;
  const table = (window as unknown as { electCourseTable?: any })
    .electCourseTable;
  if (!table || typeof table.lessons !== "function") return null;
  const counts =
    (window as unknown as { lessonId2Counts?: Record<string, any> })
      .lessonId2Counts ?? {};
  const number = (value: unknown) => {
    const result = Number(value);
    return value !== "" &&
      value !== null &&
      value !== undefined &&
      Number.isFinite(result)
      ? result
      : null;
  };
  const text = (value: string | undefined) => {
    const element = document.createElement("div");
    element.innerHTML = value ?? "";
    return (element.textContent ?? "").replace(/\s+/g, " ").trim();
  };
  const lessons: ElectionLesson[] = table
    .lessons()
    .get()
    .map((lesson: any) => {
      const span = document.getElementById("resultSpan" + lesson.id);
      const weight = span ? number((span.textContent ?? "").trim()) : null;
      const seat = counts[String(lesson.id)];
      return {
        id: number(lesson.id),
        no: lesson.no ?? "",
        name: lesson.name ?? "",
        code: lesson.code ?? "",
        credits: number(lesson.credits) ?? 0,
        courseId: number(lesson.courseId),
        courseTypeId: number(lesson.courseTypeId),
        courseTypeName: lesson.courseTypeName ?? "",
        courseTypeCode: lesson.courseTypeCode ?? "",
        teachers: text(lesson.teachers),
        campusName: lesson.campusName ?? "",
        remark: lesson.remark ?? "",
        electCourseRemark: lesson.electCourseRemark ?? "",
        examArrange: lesson.examArrange ?? "",
        scheduled: lesson.scheduled === true,
        period: number(lesson.period),
        weekHour: number(lesson.weekHour),
        startWeek: number(lesson.startWeek),
        endWeek: number(lesson.endWeek),
        revertCount: number(lesson.revertCount),
        withdrawable: lesson.withdrawable === true,
        crossCollege: lesson.crossCollege === true,
        isRestudy: lesson.isRestudy === true,
        elected: lesson.elected === true,
        weight,
        seats: seat ? { ...seat } : null,
        arrange: (lesson.arrangeInfo ?? []).map((item: any) => ({
          weekDay: number(item.weekDay),
          startUnit: number(item.startUnit),
          endUnit: number(item.endUnit),
          weekStateText: item.weekStateText ?? "",
          rooms: item.rooms ?? "",
        })),
      };
    });
  const groupRows: ElectionGroup[] = [
    ...document.querySelectorAll("#electGroupResultsTable tr.electGroupResult"),
  ].map((row) => {
    const cells = [...(row as HTMLTableRowElement).cells];
    const required = row.querySelector<HTMLInputElement>(
      ".requiredCreditsInput",
    );
    const courses = [
      ...row.querySelectorAll<HTMLOptionElement>("select option"),
    ]
      .filter((option) => option.value)
      .map((option) => ({
        code: option.value,
        name: (option.textContent ?? "").trim(),
      }));
    return {
      id: row.id,
      parent: row.getAttribute("parentNode"),
      level: number(row.getAttribute("nodeLevel")),
      courseTypeId: number(row.getAttribute("courseTypeId")),
      name: (cells[0]?.textContent ?? "").replace(/\s+/g, " ").trim(),
      requiredCredits: number(required?.value),
      earnedCredits: number((cells[1]?.textContent ?? "").trim()),
      electedCredits: number((cells[2]?.textContent ?? "").trim()),
      inProgressCredits: number((cells[3]?.textContent ?? "").trim()),
      courses,
    };
  });
  const header = [
    ...document.querySelectorAll("#electGroupResultsTable thead th"),
  ].map((cell) => (cell.textContent ?? "").replace(/\s+/g, " ").trim());
  const credit = (label: string) => {
    const value = header.find((item) => item.startsWith(label));
    if (!value) return null;
    return number(value.slice(label.length).match(/([\d.]+)/)?.[1]);
  };
  const selectedCredits = lessons
    .filter((lesson) => lesson.elected)
    .reduce((total, lesson) => total + (lesson.credits ?? 0), 0);
  const cash: Record<string, number | null> = Object.fromEntries(
    ["A", "B", "C"].map((platform) => [
      platform,
      number(
        document
          .getElementById("virtualCashSpan_PLATFORM" + platform)
          ?.textContent?.trim(),
      ),
    ]),
  );
  return {
    profileId: number(table.config?.profileId),
    isAB: String(table.config?.isAB ?? "") === "1",
    isC: String(table.config?.isC ?? "") === "1",
    cash,
    summary: {
      earnedCredits: credit("已获学分"),
      electedCredits: credit("已选学分") ?? selectedCredits,
      inProgressCredits: credit("在读学分"),
    },
    groups: groupRows,
    selectedIds: lessons
      .filter((lesson: any) => lesson.elected)
      .map((lesson: any) => lesson.id),
    lessons,
  };
}

/** Read the student's plan-completion page, including every subgroup. */
export function readPlan(): PlanCompletion | null {
  if (location.origin !== "https://eams.uestc.edu.cn") return null;
  const infoTable = document.querySelector<HTMLTableElement>(".infoTable");
  const chart = document.querySelector<HTMLTableElement>(
    "#chartView table.formTable",
  );
  if (!infoTable || !chart) return null;
  const clean = (value: string) => value.replace(/\s+/g, " ").trim();
  const number = (value: string | null | undefined) => {
    const result = Number(value);
    return value !== "" &&
      value !== null &&
      value !== undefined &&
      Number.isFinite(result)
      ? result
      : null;
  };
  const info: Record<string, string> = {};
  for (const title of infoTable.querySelectorAll<HTMLTableCellElement>(
    "td.title",
  )) {
    const key = clean(title.textContent ?? "").replace(/[:：]$/, "");
    info[key] = clean(title.nextElementSibling?.textContent ?? "");
  }
  const groups: PlanGroup[] = [];
  const courses: PlanCourse[] = [];
  const stack: { depth: number; id: string }[] = [];
  let current: string | null = null;
  const depthOf = (name: string) => {
    if (/^[一二三四五六七八九十]+\s/.test(name)) return 0;
    if (/^[（(][一二三四五六七八九十]+[)）]/.test(name)) return 1;
    const match = name.match(/^(\d+(?:\.\d+)*)/);
    return match ? match[1].split(".").length + 1 : 0;
  };
  for (const row of chart.querySelectorAll<HTMLTableRowElement>("tr")) {
    const cells = [...row.cells];
    if (
      cells.length >= 8 &&
      clean(cells[0].textContent ?? "") === "课程" &&
      clean(cells[1].textContent ?? "") === "代码"
    )
      continue;
    if (row.classList.contains("darkColumn")) {
      let name = clean(cells[0].textContent ?? "");
      const requirement = name.match(
        /\s*[（(]([^（）()]*要求[^（）()]*)[)）]\s*$/,
      );
      if (requirement) name = name.slice(0, requirement.index).trim();
      const depth = depthOf(name);
      while (stack.length && stack[stack.length - 1].depth >= depth)
        stack.pop();
      const id = "g" + groups.length;
      const passed = clean(cells[4]?.textContent ?? "");
      const remark = clean(cells[5]?.textContent ?? "");
      const credits = number(clean(cells[1]?.textContent ?? ""));
      const completed = number(clean(cells[2]?.textContent ?? ""));
      groups.push({
        id,
        parent: stack[stack.length - 1]?.id ?? null,
        depth,
        name,
        requirement: requirement?.[1] ?? null,
        requirementMode: requirement
          ? /至少一项/.test(requirement[1])
            ? "any"
            : /均应/.test(requirement[1])
              ? "all"
              : null
          : null,
        credits,
        completedCredits: completed,
        remainingCredits:
          credits !== null && completed !== null
            ? Math.max(credits - completed, 0)
            : null,
        passed,
        remark,
        satisfied: /^是/.test(passed)
          ? true
          : /否|缺/.test(passed)
            ? false
            : null,
      });
      stack.push({ depth, id });
      current = id;
    } else if (cells.length >= 8) {
      courses.push({
        group: current,
        index: clean(cells[0].textContent ?? ""),
        code: clean(cells[1].textContent ?? ""),
        name: clean(cells[2].textContent ?? ""),
        credits: number(clean(cells[3].textContent ?? "")),
        completedCredits: number(clean(cells[4].textContent ?? "")),
        score: clean(cells[5].textContent ?? ""),
        passed: clean(cells[6].textContent ?? ""),
        remark: clean(cells[7].textContent ?? ""),
      });
    }
  }
  const requirement = info["要求学分/实修学分"]?.match(
    /([\d.]+)\s*\/\s*([\d.]+)/,
  );
  const requiredCredits = number(requirement?.[1]);
  const earnedCredits = number(requirement?.[2]);
  return {
    info,
    summary: {
      requiredCredits,
      earnedCredits,
      remainingCredits:
        requiredCredits !== null && earnedCredits !== null
          ? Math.max(requiredCredits - earnedCredits, 0)
          : null,
      gpa: number(info["GPA"]),
      auditResult: info["审核结果"] ?? "",
      aestheticResult: info["美育课程审核结果"] ?? "",
      auditTime: info["审核时间"] ?? "",
    },
    groups,
    courses,
  };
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
