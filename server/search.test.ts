import { describe, expect, it } from "vitest";
import { cleanNote, focusSnippet, parseGoogle, parseRss, pickTitle, relevantHits, searchQuery } from "./search";

describe("web search", () => {
  it("keeps a google result and drops the script wall", () => {
    expect(parseGoogle("<html>enablejs</html>")).toEqual([]);
    const html = `<a href="/url?q=https://www.alfarisgrp.com/about.php&amp;sa=U"><div class="BNeawe vvjwJb AP7Wnd">مجموعة الفارس</div></a><div class="BNeawe s3v9rd AP7Wnd">تأسست عام 1991.</div>`;
    expect(parseGoogle(html)[0]).toMatchObject({ title: "مجموعة الفارس", url: "https://www.alfarisgrp.com/about.php", snippet: "تأسست عام 1991." });
  });

  it("reads a feed and ignores a result that does not answer the question", () => {
    const xml = `<item><title>باريس</title><link>https://ar.wikipedia.org/wiki/Paris</link><description>باريس عاصمة فرنسا.</description></item><item><title>ساعات</title><link>https://example.com/watches</link><description>تخفيض على الساعات.</description></item>`;
    const hits = parseRss(xml);
    expect(hits).toHaveLength(2);
    expect(relevantHits("عاصمة فرنسا", hits).map((hit) => hit.title)).toEqual(["باريس"]);
  });

  it("names the company when the question points at it", () => {
    expect(searchQuery("مين رئيسها")).toContain("مجموعة الفارس");
    expect(searchQuery("عاصمة فرنسا")).toBe("عاصمة فرنسا");
    expect(searchQuery("مين مؤسس الدولة السعودية الأولى")).toBe("مؤسس الدولة السعودية الأولى");
    expect(searchQuery("روعه تعرف مين كريستيانو")).toBe("كريستيانو");
    expect(searchQuery("تعرف مين هو")).toBe("");
    expect(cleanNote("كريستيانو رونالدو (تلفظ برتغالي: /kɾiʃˈtjɐnu/) لاعب.")).toBe("كريستيانو رونالدو لاعب.");
    expect(pickTitle("عاصمة فرنسا", ["سفارة فرنسا في واشنطن العاصمة", "فرنسا", "الرياض"])).toBe("فرنسا");
    expect(pickTitle("مين مؤسس الدولة السعودية الأولى", ["السعودية", "الدولة السعودية الأولى", "محمد بن سعود"])).toBe("الدولة السعودية الأولى");
    expect(focusSnippet("عاصمة فرنسا", "فرنسا دولة أوروبية. وعاصمتها باريس وهي أكبر مدنها.")).toContain("باريس");
  });
});
