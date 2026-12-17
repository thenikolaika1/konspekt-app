// v77. Запуск с PH8PER21_CONTENT=<закрытый JSON вне репозитория, id → StudyContent>.
// Все внешние запросы заблокированы. Облако заменено локальной заглушкой.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const ROOT = path.resolve(__dirname, "../..");
const STUB = fs.readFileSync(path.join(ROOT, "tests/v61/stub-cloud.js"), "utf8");
const CONTENT = process.env.PH8PER21_CONTENT ? JSON.parse(fs.readFileSync(process.env.PH8PER21_CONTENT, "utf8")) : null;
const PORT = 8377;
const BOOK = 'physics-8-peryshkin-2021';
const NOW = "2026-11-14T09:00:00+03:00";
const TRIAL = { status: "trial", kind: "trial", starts_at: "2026-11-10T00:00:00+03:00", ends_at: "2026-11-30T00:00:00+03:00", server_now: NOW, ai_quota: 10, ai_used: 0, ai_reserved: 0, ai_remaining: 10, ai_available: 10 };
const ENDED = { status: "expired", kind: "trial", starts_at: "2026-10-01T00:00:00+03:00", ends_at: "2026-10-21T00:00:00+03:00", server_now: NOW };

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".webmanifest": "application/manifest+json" };
const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end();
  r.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(r);
});

let pass = 0, fail = 0;
const check = (n, ok, x) => {
  ok ? pass++ : fail++;
  console.log((ok ? "PASS " : "FAIL ") + n + (ok || x === undefined ? "" : " → " + JSON.stringify(x).slice(0, 400)));
};

function catalog() {
  const vm = require("vm");
  const ctx = vm.createContext({ console: { warn() {}, log() {} } });
  ctx.window = ctx;
  for (const f of ["js/study-content.js", "js/library.js", "js/library-index.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  return ctx.K.library;
}

(async () => {
  const lib = catalog();
  const ph = lib.book("physics", BOOK);
  await new Promise((r) => srv.listen(PORT, "127.0.0.1", r));
  const browser = await chromium.launch();

  async function open(v2, vp, extra = {}) {
    const ctx = await browser.newContext({ viewport: vp, isMobile: vp.width < 1000, hasTouch: vp.width < 1000, deviceScaleFactor: 1, serviceWorkers: "block", locale: "ru-RU", colorScheme: extra.dark ? "dark" : "light" });
    const stub = STUB + (CONTENT ? `
;(() => { const C = ${JSON.stringify(CONTENT)}; const orig = window.K.cloud.libraryParagraph;
  window.K.cloud.libraryParagraph = async (s, b, p) => { const r = await orig(s, b, p); return b === "${BOOK}" && C[p] ? JSON.parse(JSON.stringify(C[p])) : r; }; })();` : "");
    await ctx.route("**/*", (route) => {
      const u = route.request().url();
      if (/\/js\/cloud\.js/.test(u)) return route.fulfill({ status: 200, contentType: "text/javascript", body: stub });
      if (!u.startsWith("http://127.0.0.1:" + PORT)) return route.abort();
      return route.continue();
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
    await page.addInitScript((t) => (window.__T = JSON.parse(t)), JSON.stringify({ kind: "user", uid: "u-1", v2 }));
    await page.goto("http://127.0.0.1:" + PORT + "/");
    await page.waitForTimeout(1500);
    for (let i = 0; i < 4; i++) {
      const b = await page.$(".welcome:not(.access) .primary");
      if (!b) break;
      await b.click();
      await page.waitForTimeout(300);
    }
    return { ctx, page, errors };
  }
  const click = async (page, sel) => { await page.click(sel); await page.waitForTimeout(250); };
  const hscroll = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 || document.body.scrollWidth > innerWidth + 1);
  async function toPhysics(page) {
    await click(page, '[data-go="library"]');
    await click(page, '[data-lib-grade="8"]');
    await click(page, '[data-lib-subject="physics"]');
  }


  const expected = [];
  for (let i = 1; i <= 61; ++i) {
    expected.push('p' + i);
    const chapter = [24,48,54,61].indexOf(i);
    if (chapter >= 0) expected.push('chapter-' + (chapter + 1) + '-summary');
  }
  for (let i = 1; i <= 10; ++i) expected.push('lab-' + i);
  expected.push('review');
  const ids = expected.map(s => 'physics-8-per21-' + s);
  check('Порядок 61 параграфа, четырёх итогов, 10 работ и повторения', ph.grade === '8' && ph.paragraphs.map(p=>p.id).join() === ids.join() && ph.paragraphs.every(p=>p.ready));
  check('Общее число готовых материалов', lib.readyCount() === 483);
  check('Четыре главы и точная редакция', ph.edition === "2021" && ph.profiles.join() === "general" &&
    [24,24,6,7].every((n,i)=>ph.paragraphs.filter(p=>p.number && p.chapter.startsWith("Глава "+(i+1)+".")).length===n) &&
    ph.paragraphs.find(p=>p.number==="46").title === "Конденсатор. Электроёмкость конденсатора" &&
    ph.paragraphs.find(p=>p.number==="61").title === "Глаз и зрение");
  for (const width of [320,768,1440]) {
    const {ctx,page,errors} = await open({...TRIAL,status:'paid',kind:'paid'}, {width,height:900}, {dark:width===768});
    await toPhysics(page);
    await click(page, '[data-lib-book="physics-8-peryshkin-2021"]');
    check(width+' px, каталог', await page.locator('[data-lib-paragraph]').count() === 76 && !(await hscroll(page)));
    for (const id of ['p1','p46','chapter-4-summary','lab-10','review']) {
      await click(page, '[data-lib-paragraph="physics-8-per21-'+id+'"]');
      await page.waitForSelector('.cn-doc');
      check(width+' px, '+id, !(await hscroll(page)) && errors.length===0, errors);
      await click(page,'[data-back]');
    }
    await ctx.close();
  }
  // Все 76 открываются, запрос — к своему учебнику; содержимое ----------
  {
    const { ctx, page, errors } = await open(TRIAL, { width: 390, height: 844 });
    await toPhysics(page);
    await click(page, `[data-lib-book="${BOOK}"]`);
    const bad = [], thin = [], junk = [], scroll = [], formulas = [];
    for (const id of ids) {
      await page.click(`[data-lib-paragraph="${id}"]`);
      await page.waitForFunction(() => document.querySelector(".cn-doc") || document.querySelector(".lib-error"), null, { timeout: 5000 }).catch(() => {});
      const r = await page.evaluate(() => ({
        call: (window.__T.calls || []).filter((c) => c.startsWith("libraryParagraph:")).pop(),
        text: (document.querySelector(".cn-doc")?.textContent || "").replace(/ /g, " "),
        tables: document.querySelectorAll(".cn-doc table").length,
        formulas: [...document.querySelectorAll(".cn-doc .formula")].map((f) => f.textContent),
        subs: document.querySelectorAll(".cn-doc sub").length,
        rawUnderscore: /[А-Яа-яA-Za-z]_[А-Яа-яA-Za-z]/.test(document.querySelector(".cn-doc")?.textContent || ""),
      }));
      if (r.call !== `libraryParagraph:physics/${BOOK}/${id}`) bad.push([id, r.call]);
      if (CONTENT) {
        const c = CONTENT[id];
        const plain = (x) => x.replace(/\*\*/g, "").replace(/\[(?:d|t|p|f):([^\]]+)\]/g, "$1").replace(/([0-9A-Za-zА-Яа-яЁёΑ-Ωα-ω)])_(?=[0-9A-Za-zА-Яа-яЁё])/g, "$1");
        const miss = [c.meta.title, ...c.sections.map((s) => s.heading), plain(c.lead), plain(c.conclusion), ...c.selfCheck.map((x) => plain(x.q))].filter((x) => !r.text.includes(x));
        const nt = c.sections.reduce((a, s) => a + s.blocks.filter((b) => b.type === "TABLE").length, 0);
        const nf = c.sections.reduce((a, s) => a + s.blocks.filter((b) => b.type === "FORMULA").length, 0);
        if (miss.length || r.tables < nt) thin.push([id, r.text.length, r.tables, nt, miss.slice(0, 2)]);
        if (r.formulas.length < nf) formulas.push([id, r.formulas, nf]);
        if (/[A-Za-zА-Яа-я]_[A-Za-zА-Яа-я0-9]/.test(JSON.stringify(c.sections).replace(/"type":"[A-Z_]+"/g, "")) && !r.subs) formulas.push([id, "нет нижних индексов"]);
        if (/undefined|NaN|\*\*|\[[dtpf]:/.test(r.text) || r.rawUnderscore) junk.push(id);
      } else if (!r.text.includes("ТЕСТОВЫЙ ТЕКСТ physics/" + BOOK + "/" + id)) thin.push([id, r.text.slice(0, 80)]);
      if (await hscroll(page)) scroll.push(id);
      if (CONTENT) {
        const answered = await page.evaluate(() => {
          const buttons = [...document.querySelectorAll(".cn-q [data-ref]")];
          return buttons.filter(b => {
            b.click();
            return b.getAttribute("aria-expanded") === "true" && document.getElementById(b.getAttribute("aria-controls"))?.textContent.trim();
          }).length;
        });
        if (answered !== CONTENT[id].selfCheck.length) thin.push([id, "раскрытие ответов", answered]);
      }
      await page.waitForTimeout(350);
      await page.click("[data-back]");
      await page.waitForSelector(`[data-lib-paragraph="${id}"]`, { timeout: 5000 }).catch(() => {});
      await page.evaluate(() => window.K.analytics.flush());
      await page.waitForTimeout(250);
    }
    check("все 76: каждый материал запрашивает у сервера свой текст (physics / physics-8-peryshkin-2021 / id)", bad.length === 0, bad);
    check(CONTENT ? "все 76: полный конспект на экране (название, все разделы, «Главное», вывод, все вопросы, таблицы)" : "все 76: показан текст, который вернул сервер для этого материала", thin.length === 0, thin);
    if (CONTENT) check("все 76: нет «undefined», «NaN», «**», нераскрытой разметки [d:…] и «_» вместо нижнего индекса", junk.length === 0, junk);
    check('Отрисованы все формулы и индексы', formulas.length===0, formulas);
    check("все 76: без горизонтальной прокрутки (390 px)", scroll.length === 0, scroll);
    await page.evaluate(() => window.K.analytics?.flush?.(true));
    await page.waitForTimeout(500);
    const seen = await page.evaluate(() => [...new Set((window.__T.tracked || []).map((e) => e.paragraph_id || e.paragraphId || e.p).filter(Boolean))]);
    check('Аналитика всех 76 материалов', seen.length === ids.length && ids.every(id=>seen.includes(id)), {count: seen.length, missing: ids.filter(id=>!seen.includes(id))});
    check("все 76: нет ошибок JS", errors.length === 0, errors);
    await ctx.close();
  }

  // ---------- 4. доступ: срок закончился — текст не показывается и не запрашивается ----------
  {
    const { ctx, page, errors } = await open(ENDED, { width: 390, height: 844 });
    await page.waitForTimeout(400);
    if (await page.$('[data-go="library"]')) {
      await toPhysics(page);
      if (await page.$(`[data-lib-book="${BOOK}"]`)) {
        await click(page, `[data-lib-book="${BOOK}"]`);
        if (await page.$('[data-lib-paragraph="physics-8-per21-p1"]')) await click(page, '[data-lib-paragraph="physics-8-per21-p1"]');
      }
      await page.waitForTimeout(500);
    }
    const r = await page.evaluate(() => ({ calls: (window.__T.calls || []).filter((c) => c.startsWith("libraryParagraph:")), doc: !!document.querySelector(".cn-doc") }));
    check("доступ: срок закончился — конспект нового учебника не показывается и не запрашивается", r.calls.length === 0 && !r.doc, r);
    check("доступ: нет ошибок JS", errors.length === 0, errors);
    await ctx.close();
  }
  await browser.close();
  srv.close();
  console.log(`ИТОГО: ${pass} PASS, ${fail} FAIL` + (CONTENT ? "" : " (без PH8PER21_CONTENT: содержимое конспектов не проверялось)"));
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
