from __future__ import annotations

import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

RIYADH = ZoneInfo("Asia/Riyadh")
MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]


def fold(value: str) -> str:
    eastern = "٠١٢٣٤٥٦٧٨٩"
    out = []
    for ch in value:
        at = eastern.find(ch)
        out.append(str(at) if at >= 0 else ch)
    text = "".join(out)
    text = re.sub(r"[أإآ]", "ا", text)
    text = text.replace("ة", "ه").replace("ى", "ي")
    text = re.sub(r"[\u064B-\u0652]", "", text)
    return re.sub(r"\s+", " ", text).strip()


def riyadh_today(now: datetime | None = None) -> datetime:
    current = now or datetime.now(RIYADH)
    local = current.astimezone(RIYADH)
    return datetime(local.year, local.month, local.day, tzinfo=RIYADH)


def format_day(day: datetime) -> str:
    return f"{day.day} {MONTHS[day.month - 1]} {day.year}"


def duration_days(text: str) -> int | None:
    folded = fold(text)
    if re.search(r"اسبوعين|جمعتين", folded):
        return 14
    if re.search(r"شهرين", folded):
        return 60
    if re.search(r"يومين", folded):
        return 2
    counted = re.search(r"(\d+)\s*(اسابيع|اسبوع|ايام|يوم|اشهر|شهر)", folded)
    if counted:
        count = int(counted.group(1))
        unit = counted.group(2)
        if unit.startswith("اسبوع") or unit == "اسابيع":
            return count * 7
        if unit.startswith("شهر") or unit == "اشهر":
            return count * 30
        return count
    if "اسبوع" in folded or "جمعه" in folded:
        return 7
    if "شهر" in folded:
        return 30
    return None


def read_dates(text: str, now: datetime | None = None) -> dict[str, str]:
    folded = fold(text)
    today = riyadh_today(now)
    if re.search(r"بعد بكره|بعد بكرا", folded):
        start_shift = 2
    elif re.search(r"بكره|بكرا|باجر|غدا|الغد", folded):
        start_shift = 1
    elif re.search(r"(^| )اليوم( |$)", folded):
        start_shift = 0
    else:
        start_shift = None
    length = duration_days(folded)
    result: dict[str, str] = {}
    if start_shift is not None:
        start = today + timedelta(days=start_shift)
        result["start"] = format_day(start)
        if length is not None:
            result["end"] = format_day(start + timedelta(days=length))
    explicit = re.search(r"من\s+(.+?)\s+(?:إلى|الى)\s+([^،,\n]+)", text)
    if explicit:
        result["start"] = explicit.group(1).strip()
        result["end"] = explicit.group(2).strip()
    pointed = re.search(r"(?:^|\s)ل\s*(\d{1,2})(?:\s|$)", folded)
    if pointed:
        number = int(pointed.group(1))
        if 1 <= number <= 31:
            result["pointed_day"] = format_day(day_in_calendar(number, today))
            result["about_end"] = bool(re.search(r"رجوع|يرجع|نهايه", folded))
    return result


def day_in_calendar(number: int, today: datetime) -> datetime:
    year, month = today.year, today.month
    if number < today.day:
        month += 1
        if month == 13:
            month, year = 1, year + 1
    while True:
        try:
            return datetime(year, month, number, tzinfo=RIYADH)
        except ValueError:
            month += 1
            if month == 13:
                month, year = 1, year + 1


def detect_kind(text: str) -> str | None:
    folded = fold(text)
    if re.search(r"اخلا|اخلد|اخلاء", folded):
        return "clearance"
    if re.search(r"تعريف راتب|تعريف الراتب|خطاب راتب|اثبات راتب", folded):
        return "salary"
    if re.search(r"اجازه|اجاز|vacation", folded):
        return "leave"
    if re.search(r"وش صار|وين الطلب|طلباتي|متابعه الطلب|حال الطلب", folded):
        return "status"
    if re.search(r"الغي|الغ الطلب|كنسل", folded):
        return "cancel"
    return None


def grab(text: str, pattern: str) -> str | None:
    match = re.search(pattern, text)
    if not match:
        return None
    value = match.group(1).strip(" ،.")
    return value if len(value) >= 2 else None


def understand(text: str, now: datetime | None = None) -> dict:
    kind = detect_kind(text)
    dates = read_dates(text, now)
    tasks = grab(text, r"(?:أسلم|اسلم|المهام|المهمة)\s+(.+)")
    if tasks:
        tasks = re.split(r"\s+و?\s*(?:الباقي|باقي|المتبقي)", tasks)[0].strip(" ،.")
    leftover = grab(text, r"(?:الباقي|باقي|المتبقي)\s+(.+)")
    purpose = grab(text, r"(?:عشان|لان|لأن|لغرض|لغاية)\s+(.+)")
    named = re.search(r"بنك\s+(\S+)", text)
    bank = f"بنك {named.group(1).strip('،.')}" if named else None
    return {
        "kind": kind,
        "start": dates.get("start"),
        "end": dates.get("end"),
        "tasks": tasks,
        "leftover": leftover,
        "purpose": purpose,
        "addressed_to": bank,
        "pointed_day": dates.get("pointed_day"),
        "about_end": dates.get("about_end", False),
    }


def missing(kind: str, details: dict) -> str | None:
    if kind == "leave":
        for field in ("start", "end", "tasks", "leftover"):
            if not details.get(field):
                return field
    elif kind == "clearance":
        for field in ("start", "tasks"):
            if not details.get(field):
                return field
    elif kind == "salary":
        for field in ("addressed_to", "purpose"):
            if not details.get(field):
                return field
    return None


QUESTIONS = {
    "start": "من متى؟ وإذا إجازة، متى الرجوع؟",
    "end": "ومتى تاريخ الرجوع؟",
    "tasks": "وش المهام اللي بتسلمها؟",
    "leftover": "وش الباقي على هالمهمة؟",
    "addressed_to": "التعريف موجه لمن؟ اسم البنك أو الجهة.",
    "purpose": "وش الغرض من تعريف الراتب؟",
}


def question(kind: str, field: str) -> str:
    if kind == "clearance" and field == "start":
        return "متى آخر يوم عمل؟"
    if kind == "clearance" and field == "tasks":
        return "وش العهد أو المهام اللي بتسلّمها؟"
    return QUESTIONS[field]


def apply_understanding(details: dict, found: dict) -> dict:
    next_details = dict(details)
    for key in ("start", "end", "tasks", "leftover", "purpose", "addressed_to"):
        if found.get(key):
            next_details[key] = found[key]
    if found.get("pointed_day") and not found.get("end") and not found.get("start"):
        if found.get("about_end") or next_details.get("start"):
            next_details["end"] = found["pointed_day"]
        else:
            next_details["start"] = found["pointed_day"]
    return next_details
