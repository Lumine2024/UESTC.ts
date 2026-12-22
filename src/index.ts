import { app, BrowserWindow, session } from "electron";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import {
  calendar,
  submit,
  readPage,
  extract,
  readElectIndex,
  readElection,
  readPlan,
  type Kind,
} from "./page";

const eams = "https://eams.uestc.edu.cn/eams/";
const paths = {
  courses: "courseTableForStd.action",
  exams: "stdExamTable.action",
  grades: "teach/grade/course/person.action",
  plan: "myPlanCompl.action",
  elect: "stdElectCourse.action",
};
export type {
  ElectionGroup,
  ElectionLesson,
  ElectionPage,
  ElectionPlatform,
  ElectionSeat,
  PlanCompletion,
  PlanCourse,
  PlanGroup,
} from "./page";
export type Options = {
  envFile?: string;
  partition?: string;
  idleMs?: number;
  loginTimeoutMs?: number;
};
export type Credentials = { studentId: string; password: string };
export type Row = Record<string, string>;
export function weightedAverage(
  rows: Row[],
  filter: (row: Row) => boolean = () => true,
) {
  let credits = 0,
    total = 0;
  for (const row of rows.filter(filter)) {
    const value =
      row["最终"] ||
      row["最终成绩"] ||
      row["总评成绩"] ||
      row["成绩"] ||
      row.score;
    const credit = Number(row["学分"] ?? row.credit);
    if (
      value?.trim() &&
      Number.isFinite(Number(value)) &&
      credit > 0 &&
      Number.isFinite(credit)
    ) {
      credits += credit;
      total += credit * Number(value);
    }
  }
  return credits ? total / credits : null;
}

export class UESTC {
  #win?: BrowserWindow;
  #tail: Promise<void> = Promise.resolve();
  #timer?: NodeJS.Timeout;
  #closed = false;
  constructor(private readonly options: Options = {}) {}
  #queue<T>(task: () => Promise<T>) {
    const result = this.#tail.then(async () => {
      if (this.#closed) throw Error("SDK 已关闭");
      clearTimeout(this.#timer);
      try {
        return await task();
      } finally {
        const idle = this.options.idleMs ?? 300000;
        if (idle > 0 && !this.#closed)
          this.#timer = setTimeout(() => this.#destroy(), idle);
      }
    });
    this.#tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  #destroy() {
    if (this.#win && !this.#win.isDestroyed()) this.#win.destroy();
    this.#win = undefined;
  }
  async close() {
    this.#closed = true;
    clearTimeout(this.#timer);
    this.#destroy();
    await this.#tail;
  }
  async #browser() {
    await app.whenReady();
    if (this.#closed) throw Error("SDK 已关闭");
    if (this.#win && !this.#win.isDestroyed()) return this.#win;
    const ses = session.fromPartition(
      this.options.partition ?? "persist:uestc-ts",
    );
    ses.setPermissionRequestHandler((_wc, _permission, done) => done(false));
    const win = new BrowserWindow({
      show: false,
      width: 1150,
      height: 820,
      autoHideMenuBar: true,
      webPreferences: {
        session: ses,
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        backgroundThrottling: false,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    const restrict = (event: Electron.Event, url: string) => {
      const u = new URL(url);
      if (u.protocol !== "https:" || !u.hostname.endsWith(".uestc.edu.cn"))
        event.preventDefault();
    };
    win.webContents.on("will-navigate", restrict);
    win.webContents.on("will-redirect", restrict);
    this.#win = win;
    return win;
  }
  async #go(win: BrowserWindow, url: string, referrer?: string) {
    try {
      await win.loadURL(url, referrer ? { httpReferrer: referrer } : undefined);
    } catch (error) {
      if (
        win.isDestroyed() ||
        (error as { code?: string }).code !== "ERR_ABORTED"
      )
        throw Error("教务页面加载失败，请检查网络");
    }
  }
  #credentials() {
    const file = this.options.envFile ?? resolve(".env");
    const data = existsSync(file)
      ? parseEnv(readFileSync(file, "utf8").replace(/^\uFEFF/, ""))
      : {};
    return {
      studentId: data.STUDENT_ID ?? process.env.STUDENT_ID,
      password: data.STUDENT_PASSWORD ?? process.env.STUDENT_PASSWORD,
    };
  }
  login(credentials?: Credentials) {
    return this.#queue(async () => {
      await this.#login(credentials);
    });
  }
  async #login(credentials?: Credentials) {
    // A live EAMS window already carries the authenticated session. Reusing it
    // avoids a fresh sign-in on every operation (the school rate-limits those).
    const existing = this.#win;
    if (
      existing &&
      !existing.isDestroyed() &&
      existing.webContents.getURL().startsWith(eams) &&
      !existing.webContents.isLoadingMainFrame() &&
      (await this.#eval(existing, () => {
        return (
          location.origin === "https://eams.uestc.edu.cn" &&
          document.readyState !== "loading" &&
          Boolean(
            document.querySelector(
              ".toolbar-title,#chartView,.infoTable,#electGroupResultsTable,#electIndexNotice0,#electableLessonList,#courseTable",
            ),
          )
        );
      }).catch(() => false))
    )
      return existing;
    const w = await this.#browser();
    await this.#go(w, eams);
    await delay(3000);
    let submitted = false;
    let blank = 0;
    const deadline = Date.now() + (this.options.loginTimeoutMs ?? 300000);
    while (Date.now() < deadline) {
      if (w.isDestroyed()) throw Error("已取消登录");
      const url = new URL(w.webContents.getURL());
      if (url.origin === "https://idas.uestc.edu.cn") {
        if (!submitted && url.pathname === "/authserver/login") {
          const { studentId, password } = credentials ?? this.#credentials();
          if (studentId && password) {
            const submit = async (id: string, pw: string) => {
              if (
                location.origin !== "https://idas.uestc.edu.cn" ||
                location.pathname !== "/authserver/login"
              )
                return false;
              const form = document.querySelector("#pwdFromId");
              if (!form) return false;
              document.querySelector<HTMLElement>("#userNameLogin_a")?.click();
              await new Promise((r) => setTimeout(r, 650));
              for (const [key, value] of [
                ["username", id],
                ["password", pw],
              ]) {
                const input = [
                  ...document.querySelectorAll<HTMLInputElement>(
                    "input[id=" + key + "]",
                  ),
                ].find((i) => i.offsetWidth > 0)!;
                input.focus();
                input.value = value;
                input.dispatchEvent(new Event("input", { bubbles: true }));
                input.dispatchEvent(new Event("change", { bubbles: true }));
                input.blur();
              }
              [...document.querySelectorAll<HTMLElement>("[id=login_submit]")]
                .find((i) => i.offsetWidth > 0)!
                .click();
              return true;
            };
            if (w.webContents.isLoadingMainFrame()) {
              await delay(500);
              continue;
            }
            submitted = true;
            await w.webContents
              .executeJavaScript(
                "(" +
                  submit +
                  ")(" +
                  JSON.stringify(studentId) +
                  "," +
                  JSON.stringify(password) +
                  ")",
              )
              .catch(() => false);
            await delay(1400);
            continue;
          }
        }
        if (!w.isVisible()) {
          w.show();
          w.focus();
        }
      }
      if (
        url.origin === "https://eams.uestc.edu.cn" &&
        !w.webContents.isLoadingMainFrame()
      ) {
        if (
          url.pathname === "/eams/home.action" ||
          url.pathname === "/eams/home!index.action"
        ) {
          // Enter the official course menu first. Direct deep links can fail on a resumed session.
          await this.#go(w, eams + "home!submenus.action?menu.id=");
          await delay(600);
          await this.#go(w, eams + "home!childmenus.action?menu.id=844");
          await delay(500);
          await this.#go(w, eams + paths.courses);
        }
        if ((await this.#eval(w, readPage).catch(() => null))?.ready) {
          w.hide();
          return w;
        }
        const notice = await this.#eval(w, () =>
          document.body.innerText.trim(),
        ).catch(() => "");
        if (/登录频繁|频繁登录|将被冻结/.test(notice))
          throw Error(notice.slice(0, 500) || "账号登录频繁");
      }
      if (
        url.origin === "https://eams.uestc.edu.cn" &&
        !w.webContents.isLoadingMainFrame() &&
        ++blank > 16
      )
        throw Error("教务入口未返回登录页或主页，请检查学校网络与会话状态");
      await delay(500);
    }
    w.hide();
    throw Error("登录超时");
  }
  async #eval<A extends unknown[], T>(
    w: BrowserWindow,
    fn: (...args: A) => T,
    ...args: A
  ): Promise<Awaited<T>> {
    return w.webContents.executeJavaScript(
      "(" + fn + ")(..." + JSON.stringify(args) + ")",
    );
  }

  async #page(kind: Kind, reuse = false) {
    const win = await this.#browser();
    if (!win.webContents.getURL().startsWith(eams)) await this.#login();
    if (!reuse || win.webContents.getURL() !== eams + paths[kind])
      await this.#go(win, eams + paths[kind]);
    if (win.webContents.getURL().startsWith("https://idas.uestc.edu.cn/")) {
      await this.#login();
      await this.#go(win, eams + paths[kind]);
    }
    for (let i = 0; i < 20; i++) {
      await delay(350);
      if (win.isDestroyed()) throw Error("窗口已关闭");
      if ((await this.#eval(win, readPage).catch(() => null))?.ready)
        return win;
    }
    throw Error("未读取到教务学期控件");
  }
  async #open(action: string) {
    const win = await this.#browser();
    if (!win.webContents.getURL().startsWith(eams)) await this.#login();
    if (win.webContents.getURL() !== eams + action)
      await this.#go(win, eams + action);
    if (win.webContents.getURL().startsWith("https://idas.uestc.edu.cn/")) {
      await this.#login();
      await this.#go(win, eams + action);
    }
    return win;
  }
  getCurrentSemester() {
    return this.#queue(async () => {
      const w = await this.#page("courses", true);
      const term = (await this.#eval(w, readPage)).semester;
      if (!term) throw Error("无法读取默认学期");
      return term;
    });
  }
  async #calendar(w: BrowserWindow) {
    const list = await this.#eval(w, calendar).catch(() => []);
    if (!list.length) throw Error("学期列表无法读取");
    return list;
  }
  getSemesterIds() {
    return this.#queue(async () =>
      Object.fromEntries(
        (await this.#calendar(await this.#page("courses", true))).map((x) => [
          x.semester,
          Number(x.id),
        ]),
      ),
    );
  }
  getSemesters() {
    return this.#queue(async () =>
      (await this.#calendar(await this.#page("courses", true))).map(
        (x) => x.semester,
      ),
    );
  }
  async #query(kind: Kind, semester?: string) {
    if (
      semester !== undefined &&
      (typeof semester !== "string" || !/^\d{4}-\d{4}-\d+$/.test(semester))
    )
      throw Error("学期格式应为 YYYY-YYYY-N");
    const w = await this.#page(kind);
    const current = (await this.#eval(w, readPage)).semester;
    const target = semester ?? current;
    const item = (await this.#calendar(w)).find((i) => i.semester === target);
    if (!item || !target) throw Error("不可选的学期");

    // The school starts an asynchronous default query on page load.
    for (let i = 0; i < 30; i++) {
      const busy = await this.#eval(w, () =>
        Boolean(
          (window as Window & { jQuery?: { active: number } }).jQuery?.active,
        ),
      );
      if (!busy) break;
      await delay(200);
    }
    if (current === target) {
      const existing = await this.#eval(w, extract, kind);
      if (existing) return { semester: target, ...existing };
    }
    const ready = await this.#eval(w, submit, item.id, target);
    if (!ready) throw Error("查询按钮或学期编号不匹配");
    for (let i = 0; i < 20; i++) {
      await delay(400);
      if (w.isDestroyed()) throw Error("窗口已关闭");
      if (i === 12) await this.#eval(w, submit, item.id, target);
      const data = await this.#eval(w, extract, kind).catch(() => null);
      if (data) {
        if ((await this.#eval(w, readPage)).semester !== target)
          throw Error("结果页学期不匹配");
        return { semester: target, ...data };
      }
    }
    throw Error("未读取到结果表");
  }
  getTimetable(semester?: string) {
    return this.#queue(() => this.#query("courses", semester));
  }
  getExams(semester?: string) {
    return this.#queue(() => this.#query("exams", semester));
  }
  getGrades(semester?: string) {
    return this.#queue(() => this.#query("grades", semester));
  }
  async #platforms(w: BrowserWindow) {
    for (let i = 0; i < 20; i++) {
      await delay(350);
      if (w.isDestroyed()) throw Error("窗口已关闭");
      const data = await this.#eval(w, readElectIndex).catch(() => null);
      if (data) return data.profiles;
    }
    throw Error("未读取到选课平台");
  }
  async #election<T extends { id: number }>(w: BrowserWindow, platform: T) {
    const target =
      eams +
      "stdElectCourse!defaultPage.action?electionProfile.id=" +
      platform.id;
    if (w.webContents.getURL() !== target)
      await this.#go(w, target, eams + paths.elect);
    if (w.webContents.getURL().startsWith("https://idas.uestc.edu.cn/")) {
      await this.#login();
      await this.#go(w, target, eams + paths.elect);
    }
    for (let i = 0; i < 25; i++) {
      await delay(400);
      if (w.isDestroyed()) throw Error("窗口已关闭");
      const data = await this.#eval(w, readElection).catch(() => null);
      if (data) return { platform, ...data };
      if (
        i === 4 &&
        (await this.#eval(w, () =>
          document.body.innerText.includes("非规定时间进行的选课"),
        ).catch(() => false))
      )
        throw Error("当前不在该选课平台的开放时间");
    }
    throw Error("未读取到选课界面");
  }
  getElectionPlatforms() {
    return this.#queue(async () =>
      this.#platforms(await this.#open(paths.elect)),
    );
  }
  getElection(profileId: number) {
    return this.#queue(async () => {
      if (!Number.isInteger(profileId)) throw Error("选课平台编号无效");
      const w = await this.#open(paths.elect);
      const platform = (await this.#platforms(w)).find(
        (item) => item.id === profileId,
      );
      if (!platform || !platform.href)
        throw Error("选课平台不存在或当前不可进入");
      return this.#election(w, platform);
    });
  }
  getElections() {
    return this.#queue(async () => {
      const w = await this.#open(paths.elect);
      const platforms = await this.#platforms(w);
      const result = [];
      for (const platform of platforms) {
        if (!platform.href) continue;
        result.push(await this.#election(w, platform));
      }
      return result;
    });
  }
  getPlanCompletion() {
    return this.#queue(async () => {
      const w = await this.#open(paths.plan);
      for (let i = 0; i < 20; i++) {
        await delay(350);
        if (w.isDestroyed()) throw Error("窗口已关闭");
        const data = await this.#eval(w, readPlan).catch(() => null);
        if (data) return data;
      }
      throw Error("未读取到计划完成情况");
    });
  }
}

/** Only expose read-only operations, never the browser, password or session. */
export function createTools(sdk: UESTC) {
  return {
    getCurrentSemester: () => sdk.getCurrentSemester(),
    getSemesters: () => sdk.getSemesters(),
    getTimetable: ({ semester }: { semester?: string } = {}) =>
      sdk.getTimetable(semester),
    getExams: ({ semester }: { semester?: string } = {}) =>
      sdk.getExams(semester),
    getGrades: ({ semester }: { semester?: string } = {}) =>
      sdk.getGrades(semester),
    getElectionPlatforms: () => sdk.getElectionPlatforms(),
    getElection: ({ profileId }: { profileId: number }) =>
      sdk.getElection(profileId),
    getElections: () => sdk.getElections(),
    getPlanCompletion: () => sdk.getPlanCompletion(),
  };
}
