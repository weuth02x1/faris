import { describe, expect, it } from "vitest";
import { absorb, asksWorld, cover, emptyDraft, needsModel, personLabel, readJson, socialReply, spokenDates, turn, unsure, type Person, type Reading } from "./dialogue";

const people: Person[] = [
  { id: "peer", name: "زميل", department: "التشغيل" },
  { id: "peer-b", name: "زميلة", department: "التشغيل" },
  { id: "desk", name: "موارد", department: "الموارد" },
];

describe("side-project dialogue", () => {
  it("fills a vacation from one sentence and keeps the department on the recipient", () => {
    const result = turn(
      emptyDraft(),
      "أبي إجازة من 1 يونيو إلى 15 يونيو، وأسلم متابعة الرواتب لزميل، وباقي تقرير الأسبوع",
      people,
    );
    expect(result.ready).toBe(true);
    expect(result.draft.intent).toBe("vacation");
    expect(result.draft.start).toBe("1 يونيو");
    expect(result.draft.end).toBe("15 يونيو");
    expect(result.draft.tasks).toBe("متابعة الرواتب");
    expect(result.draft.leftover).toBe("تقرير الأسبوع");
    expect(result.draft.recipientId).toBe("peer");
    expect(result.say).toContain(personLabel(people[0]));
    expect(result.say).toContain("ما انرسل");
  });

  it("reads tomorrow and a return a week later", () => {
    const clock = new Date("2026-12-01T12:00:00Z");
    expect(spokenDates("بكره ويرجع بعد اسبوع", clock)).toEqual({
      start: "2 ديسمبر 2026",
      end: "9 ديسمبر 2026",
    });
    const first = turn(emptyDraft(), "احتاج اطلع اجازه", people);
    expect(first.draft.intent).toBe("vacation");
    expect(first.draft.start).toBeNull();
    const dates = turn(first.draft, "بكره ويرجع بعد اسبوع", people);
    expect(dates.draft.start).toMatch(/^\d+ \S+ \d{4}$/);
    expect(dates.draft.end).toMatch(/^\d+ \S+ \d{4}$/);
    expect(dates.draft.start).not.toContain("بكره");
    expect(dates.say).toContain("تمام، من");
    expect(dates.say).toContain("المهام");
    expect(dates.say).not.toContain("تاريخ الرجوع");
    const moved = turn(
      { ...dates.draft, start: "3 ديسمبر 2026", end: "10 ديسمبر 2026" },
      "خليها ل12",
      people,
    );
    expect(moved.draft.start).toBe("3 ديسمبر 2026");
    expect(moved.draft.end).toBe("12 ديسمبر 2026");
    expect(moved.draft.tasks).toBeNull();
    expect(moved.say).toContain("إلى 12 ديسمبر 2026");
    expect(moved.say).toContain("المهام");
    expect(moved.say).not.toContain("الباقي");
    const longer = turn(
      { ...dates.draft, start: "4 ديسمبر 2026", end: "11 ديسمبر 2026" },
      "اقولك خلي الرجوع بعد اسبوعين احسن",
      people,
    );
    expect(longer.draft.start).toBe("4 ديسمبر 2026");
    expect(longer.draft.end).toBe("18 ديسمبر 2026");
    expect(longer.draft.tasks).toBeNull();
    expect(longer.draft.leftover).toBeNull();
    expect(longer.say).toContain("إلى 18 ديسمبر 2026");
    expect(longer.say).toContain("المهام");
    const again = turn(longer.draft, "اقولك خلي الرجوع بعد اسبوعين احسن", people);
    expect(again.draft.tasks).toBeNull();
    expect(again.draft.leftover).toBeNull();
    expect(again.draft.end).toBe("18 ديسمبر 2026");
    const polluted = turn(
      {
        ...longer.draft,
        end: "11 ديسمبر 2026",
        tasks: "اقولك خلي الرجوع بعد اسبوعين احسن",
        leftover: "اقولك خلي الرجوع بعد اسبوعين احسن",
      },
      "اقولك خلي الرجوع بعد اسبوعين احسن",
      people,
    );
    expect(polluted.draft.end).toBe("18 ديسمبر 2026");
    expect(polluted.draft.tasks).toBeNull();
    expect(polluted.draft.leftover).toBeNull();
    expect(polluted.say).toContain("المهام");
    const fortnight = turn(
      { ...emptyDraft(), intent: "vacation", start: "4 ديسمبر 2026", end: "11 ديسمبر 2026" },
      "خل الرجعة جمعتين",
      people,
    );
    expect(fortnight.draft.end).toBe("18 ديسمبر 2026");
    expect(fortnight.draft.tasks).toBeNull();
    const said = "عايز أطلع من بكرا اسبوعين";
    const spoken = spokenDates(said, new Date("2026-12-03T06:00:00Z"));
    expect(spoken).toEqual({ start: "4 ديسمبر 2026", end: "18 ديسمبر 2026" });
    const opened = turn(emptyDraft(), said, people);
    expect(opened.draft.intent).toBe("vacation");
    expect(opened.draft.tasks).toBeNull();
  });

  it("follows a model reading when the dialect misses the saved phrases", () => {
    const blank: Reading = {
      intent: null,
      start: null,
      end: null,
      tasks: null,
      leftover: null,
      recipient: null,
      email: null,
      identityFor: null,
      identityReason: null,
      say: null,
    };
    const draft = { ...emptyDraft(), intent: "vacation" as const, start: "4 ديسمبر 2026", end: "11 ديسمبر 2026" };
    const longer = absorb(draft, "بدي المدة تصير أسبوعين أحسن", { ...blank, end: "18 ديسمبر 2026" }, people);
    expect(longer.draft.end).toBe("18 ديسمبر 2026");
    expect(longer.draft.tasks).toBeNull();
    expect(longer.say).toContain("18 ديسمبر 2026");
    expect(longer.say).toContain("المهام");

    const named = absorb(draft, "خليها ل12", { ...blank, end: "2 ديسمبر 2026", tasks: "خليها ل12" }, people);
    expect(named.draft.end).toBe("12 ديسمبر 2026");
    expect(named.draft.tasks).toBeNull();

    const task = absorb(
      { ...draft, end: "18 ديسمبر 2026" },
      "الشغل اللي بسلمه هو متابعة الرواتب",
      { ...blank, tasks: "متابعة الرواتب" },
      people,
    );
    expect(task.draft.tasks).toBe("متابعة الرواتب");
    expect(task.say).toContain("الباقي");

    const parsed = readJson('كلام {"intent":"vacation","start":"4 ديسمبر 2026","end":null,"tasks":null,"leftover":null,"recipient":null}');
    expect(parsed?.intent).toBe("vacation");
    expect(parsed?.start).toBe("4 ديسمبر 2026");
    expect(parsed?.end).toBeNull();
    expect(readJson("مو جيسون")).toBeNull();
    const dated = { ...emptyDraft(), intent: "vacation" as const, start: "4 ديسمبر 2026", end: "11 ديسمبر 2026" };
    const moved = turn(dated, "خلي الرجوع لبعد اسبوعين", people);
    expect(needsModel(dated, moved, "خلي الرجوع لبعد اسبوعين")).toBe(false);
    const desk = turn(moved.draft, "تنظيم سطح المكتب", people);
    expect(needsModel(moved.draft, desk, "تنظيم سطح المكتب")).toBe(false);
    const odd = turn(dated, "بدي المدة تصير أسبوعين أحسن", people);
    expect(needsModel(dated, odd, "بدي المدة تصير أسبوعين أحسن")).toBe(true);
  });

  it("asks one missing piece at a time", () => {
    const first = turn(emptyDraft(), "أبي إجازة", people);
    expect(first.ready).toBe(false);
    expect(first.say).toContain("من متى");

    const dates = turn(first.draft, "من 1 يونيو إلى 15 يونيو", people);
    expect(dates.draft.start).toBe("1 يونيو");
    expect(dates.say).toContain("المهام");

    const tasks = turn(dates.draft, "متابعة الرواتب", people);
    expect(tasks.draft.tasks).toBe("متابعة الرواتب");
    expect(tasks.say).toContain("الباقي");

    const left = turn(tasks.draft, "تقرير الأسبوع", people);
    expect(left.choices.map(personLabel)).toEqual(["زميل · التشغيل", "زميلة · التشغيل", "موارد · الموارد"]);
    const done = turn(left.draft, "موارد", people);
    expect(done.ready).toBe(true);
    expect(done.draft.recipientId).toBe("desk");
  });

  it("keeps a greeting out of the leave dates", () => {
    const opened = turn(emptyDraft(), "أبي إجازة", people);
    const greeted = turn(opened.draft, "كيفك", people);
    expect(greeted.draft.intent).toBe("vacation");
    expect(greeted.draft.start).toBeNull();
    expect(greeted.draft.end).toBeNull();
  });

  it("treats a company identity as its own request", () => {
    const result = turn(emptyDraft(), "أبي طلب هوية لزميل لأن البطاقة ضاعت", people);
    expect(result.draft.intent).toBe("identity");
    expect(result.draft.identityFor).toBe("زميل");
    expect(result.draft.identityReason).toBe("البطاقة ضاعت");
    expect(result.draft.recipientId).toBeNull();
    expect(result.ready).toBe(false);
    expect(result.choices.map((person) => person.department)).toContain("الموارد");
  });

  it("answers a greeting without opening a request", () => {
    expect(socialReply("السلام عليكم")).toContain("وعليكم السلام");
    expect(socialReply("كيف حالك")).toContain("بخير");
    expect(socialReply("صباح الخير")).toBe("صباح النور.");
    expect(socialReply("الو")).toBe("هلا، تفضل.");
    expect(socialReply("كيفك")).toContain("بخير");
    expect(socialReply("كيفك يا وحش")).toContain("يا وحش");
    expect(socialReply("وانا شهد")).toBe("أهلاً شهد. أنا فارس.");
    expect(socialReply("أنا شهد")).toBe("أهلاً شهد. أنا فارس.");
    expect(socialReply("شفيك تردد")).toContain("آسف");
    expect(socialReply("شفيك تردد")).not.toContain("ترد");
    expect(socialReply("وش ساعات الدوام؟")).toBeNull();
    expect(cover("حلو كيفك")).toBe("حلو، بخير الحمد لله. كيفك؟");
    expect(cover("كيفك يا وحش وش اسمك")).toContain("وحش");
    expect(cover("كيفك يا وحش وش اسمك")).toContain("فارس");
    expect(cover("بخير وش اسمك")).toContain("الله يديمها");
    expect(cover("بخير وش اسمك")).toContain("فارس");
    expect(cover("مين محمد بن سلمان")).toBeNull();
    expect(asksWorld("مين محمد بن سلمان")).toBe(true);
    expect(asksWorld("ليش ما تفهمني")).toBe(false);
    expect(asksWorld("وش اسمك")).toBe(false);
    expect(asksWorld("كم عمرك")).toBe(false);
    expect(asksWorld("وش معنى الحياة")).toBe(false);
    expect(asksWorld("ليش السماء زرقاء")).toBe(false);
    expect(asksWorld("لو كنت قطة وين تروح")).toBe(false);
    expect(socialReply("هههههه")).toContain("سؤال");
    expect(socialReply("قول نكته")).toContain("الدوام");
    expect(socialReply("لحول الله")).toContain("لا حول");
    expect(unsure("زوط")).toContain("زوط");
    const joke = turn(emptyDraft(), "ابي نكتة سريعة", people);
    expect(joke.draft.intent).toBeNull();
    const result = turn(emptyDraft(), "السلام عليكم", people);
    expect(result.draft.intent).toBeNull();
    expect(result.ready).toBe(false);
  });

  it("asks for her email when the name is outside the directory", () => {
    const filled = {
      ...emptyDraft(),
      intent: "vacation" as const,
      start: "بكرة",
      end: "23 ديسمبر",
      tasks: "تنظيم العمل",
      leftover: "ولا شي",
    };
    const named = turn(filled, "لمياء قسم التقنيه", people);
    expect(named.draft.recipientId).toBeNull();
    expect(named.draft.recipientName).toBe("لمياء قسم التقنيه");
    expect(named.say).toContain("إيميل");
    expect(named.ready).toBe(false);

    const outside = turn(named.draft, "lamia@gmail.com", people);
    expect(outside.draft.recipientEmail).toBeNull();
    expect(outside.say).toContain("من الفارس");

    const ready = turn(named.draft, "lamia@alfarisgrp.com", people);
    expect(ready.draft.recipientEmail).toBe("lamia@alfarisgrp.com");
    expect(ready.ready).toBe(true);
    expect(ready.say).toContain("توافق");
  });

  it("reads a clearance even when the word is shortened", () => {
    const result = turn(emptyDraft(), "ابي اطلب أخلد طرف", people);
    expect(result.draft.intent).toBe("clearance");
    expect(result.draft.recipientName).toBeNull();
  });

  it("keeps an unfamiliar request as a draft instead of sending it", () => {
    const result = turn(emptyDraft(), "أبي طلب طابعة جديدة للقسم", people);
    expect(result.draft.intent).toBe("other");
    expect(turn(emptyDraft(), "ابغى وصفة كبسة", people).draft.intent).toBeNull();
    expect(result.ready).toBe(false);
    expect(result.choices).toHaveLength(3);
  });
});
