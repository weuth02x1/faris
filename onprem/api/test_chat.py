from datetime import datetime
from zoneinfo import ZoneInfo

from app.chat import apply_understanding, missing, understand

RIYADH = ZoneInfo("Asia/Riyadh")
NOW = datetime(2026, 12, 3, 9, 0, tzinfo=RIYADH)


def test_leave_from_gulf_sentence():
    found = understand("أبي إجازة بكرة ويرجع بعد أسبوعين وأسلم تنظيم المكتب وباقي التقرير", NOW)
    assert found["kind"] == "leave"
    assert found["start"] == "4 ديسمبر 2026"
    assert found["end"] == "18 ديسمبر 2026"
    assert found["tasks"] == "تنظيم المكتب"
    assert found["leftover"] == "التقرير"
    details = apply_understanding({}, found)
    assert missing("leave", details) is None


def test_return_day_correction_does_not_become_a_task():
    found = understand("اقولك خلي الرجوع ل12 احسن", NOW)
    details = apply_understanding({"start": "4 ديسمبر 2026", "end": "11 ديسمبر 2026"}, found)
    assert details["end"] == "12 ديسمبر 2026"
    assert details.get("tasks") is None


def test_clearance_and_salary_and_status():
    assert understand("أبي إخلاء طرف آخر يوم بكرة", NOW)["kind"] == "clearance"
    salary = understand("أبي تعريف راتب للبنك الأهلي عشان قرض", NOW)
    assert salary["kind"] == "salary"
    assert salary["addressed_to"] == "بنك الأهلي"
    assert salary["purpose"] == "قرض"
    assert understand("وش صار على طلبي", NOW)["kind"] == "status"
