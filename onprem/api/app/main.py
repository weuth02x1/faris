from __future__ import annotations

import json
import os
import secrets
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from .auth import verify_password
from .chat import apply_understanding, missing, question, understand
from .db import connect, migrate, seed

app = FastAPI(title="فارس")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "http://127.0.0.1:4480").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

KIND_LABEL = {"leave": "إجازة", "clearance": "إخلاء طرف", "salary": "تعريف راتب"}
STATUS_LABEL = {
    "draft": "مسودة",
    "pending_manager": "بانتظار المدير",
    "pending_hr": "بانتظار الموارد",
    "approved": "معتمد",
    "rejected": "مرفوض",
    "cancelled": "ملغى",
}


class LoginBody(BaseModel):
    email: str
    password: str


class ChatBody(BaseModel):
    text: str


class DecisionBody(BaseModel):
    decision: str
    note: str = ""


@app.on_event("startup")
def startup() -> None:
    migrate()
    seed(os.environ.get("SEED_PASSWORD", "Faris@2026"))


def audit(conn, actor_id: str | None, action: str, entity: str, entity_id: str = "", detail: dict | None = None) -> None:
    conn.execute(
        "insert into audit_log (id, actor_id, action, entity, entity_id, detail) values (%s,%s,%s,%s,%s,%s)",
        (secrets.token_hex(8), actor_id, action, entity, entity_id, json.dumps(detail or {}, ensure_ascii=False)),
    )


def employee_by_token(conn, authorization: str | None):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "يلزم تسجيل الدخول")
    token = authorization.split(" ", 1)[1].strip()
    row = conn.execute(
        """select e.* from sessions s
           join employees e on e.id = s.employee_id
           where s.token = %s and s.expires_at > now() and e.active""",
        (token,),
    ).fetchone()
    if not row:
        raise HTTPException(401, "الجلسة انتهت")
    return row


def public_employee(row) -> dict:
    return {
        "id": row["id"],
        "email": row["email"],
        "name": row["name"],
        "employeeNumber": row["employee_number"],
        "title": row["title"],
        "department": row["department"],
        "role": row["role"],
        "managerId": row["manager_id"],
    }


def public_request(row) -> dict:
    return {
        "id": row["id"],
        "kind": row["kind"],
        "kindLabel": KIND_LABEL[row["kind"]],
        "status": row["status"],
        "statusLabel": STATUS_LABEL[row["status"]],
        "requesterId": row["requester_id"],
        "assigneeId": row["assignee_id"],
        "details": row["details"],
        "createdAt": row["created_at"].isoformat(),
        "updatedAt": row["updated_at"].isoformat(),
    }


@app.get("/health")
def health():
    ollama = False
    host = os.environ.get("OLLAMA_HOST", "").rstrip("/")
    if host:
        try:
            response = httpx.get(f"{host}/api/tags", timeout=1.5)
            ollama = response.status_code == 200
        except httpx.HTTPError:
            ollama = False
    return {"ok": True, "ollama": ollama, "model": os.environ.get("OLLAMA_MODEL", "qwen3:8b")}


@app.post("/auth/login")
def login(body: LoginBody):
    email = body.email.strip().lower()
    with connect() as conn:
        row = conn.execute("select * from employees where lower(email) = %s and active", (email,)).fetchone()
        if not row or not verify_password(body.password, row["password_hash"]):
            audit(conn, row["id"] if row else None, "login_failed", "session", email)
            conn.commit()
            raise HTTPException(403, "الإيميل أو كلمة المرور غير صحيحة")
        token = secrets.token_hex(24)
        conn.execute(
            "insert into sessions (token, employee_id, expires_at) values (%s,%s,%s)",
            (token, row["id"], datetime.now(timezone.utc) + timedelta(hours=12)),
        )
        audit(conn, row["id"], "login", "session", row["id"])
        conn.commit()
        return {"token": token, "employee": public_employee(row)}


@app.post("/auth/logout")
def logout(authorization: str | None = Header(default=None)):
    if not authorization or not authorization.lower().startswith("bearer "):
        return {"ok": True}
    token = authorization.split(" ", 1)[1].strip()
    with connect() as conn:
        conn.execute("delete from sessions where token = %s", (token,))
        conn.commit()
    return {"ok": True}


@app.get("/me")
def me(authorization: str | None = Header(default=None)):
    with connect() as conn:
        return {"employee": public_employee(employee_by_token(conn, authorization))}


@app.get("/employees")
def employees(authorization: str | None = Header(default=None)):
    with connect() as conn:
        actor = employee_by_token(conn, authorization)
        if actor["role"] not in ("hr", "owner"):
            raise HTTPException(403, "دليل الموظفين للموارد والمالك")
        rows = conn.execute("select * from employees where active order by name").fetchall()
        return {"employees": [public_employee(row) for row in rows]}


@app.get("/requests")
def list_requests(authorization: str | None = Header(default=None)):
    with connect() as conn:
        actor = employee_by_token(conn, authorization)
        if actor["role"] in ("hr", "owner"):
            rows = conn.execute("select * from requests order by updated_at desc limit 80").fetchall()
        elif actor["role"] == "manager":
            rows = conn.execute(
                "select * from requests where requester_id = %s or assignee_id = %s order by updated_at desc limit 80",
                (actor["id"], actor["id"]),
            ).fetchall()
        else:
            rows = conn.execute(
                "select * from requests where requester_id = %s order by updated_at desc limit 80",
                (actor["id"],),
            ).fetchall()
        return {"requests": [public_request(row) for row in rows]}


@app.get("/audit")
def audit_list(authorization: str | None = Header(default=None)):
    with connect() as conn:
        actor = employee_by_token(conn, authorization)
        if actor["role"] not in ("hr", "owner"):
            raise HTTPException(403, "سجل العمليات للموارد والمالك")
        rows = conn.execute(
            """select a.action, a.entity, a.entity_id, a.detail, a.created_at, e.name as actor
               from audit_log a left join employees e on e.id = a.actor_id
               order by a.created_at desc limit 80"""
        ).fetchall()
        return {
            "events": [
                {
                    "action": row["action"],
                    "entity": row["entity"],
                    "entityId": row["entity_id"],
                    "detail": row["detail"],
                    "actor": row["actor"],
                    "createdAt": row["created_at"].isoformat(),
                }
                for row in rows
            ]
        }


def open_draft(conn, employee_id: str):
    return conn.execute(
        "select * from requests where requester_id = %s and status = 'draft' order by updated_at desc limit 1",
        (employee_id,),
    ).fetchone()


def save_message(conn, employee_id: str, role: str, content: str) -> None:
    conn.execute(
        "insert into messages (id, employee_id, role, content) values (%s,%s,%s,%s)",
        (secrets.token_hex(8), employee_id, role, content[:2000]),
    )


def recent_messages(conn, employee_id: str) -> list[dict]:
    rows = conn.execute(
        "select role, content from messages where employee_id = %s order by created_at desc limit 8",
        (employee_id,),
    ).fetchall()
    return [{"role": row["role"], "content": row["content"]} for row in reversed(rows)]


def usable_reply(reply: str, heard: str) -> bool:
    if not reply.strip() or reply.strip() == heard.strip():
        return False
    if any(ch.isascii() and ch.isalpha() for ch in reply) and sum(ch.isascii() and ch.isalpha() for ch in reply) >= 4:
        return False
    return True


def ollama_reply(history: list[dict], message: str, note: str) -> str | None:
    host = os.environ.get("OLLAMA_HOST", "").rstrip("/")
    if not host:
        return None
    messages = history[-8:] + [{"role": "user", "content": message if not note else f"{message}\n\nسياق الطلب:\n{note}"}]
    try:
        response = httpx.post(
            f"{host}/api/chat",
            json={
                "model": os.environ.get("OLLAMA_MODEL", "qwen3:8b"),
                "stream": False,
                "think": False,
                "keep_alive": "30m",
                "options": {"num_predict": 160, "temperature": 0.6},
                "messages": messages,
            },
            timeout=20,
        )
        response.raise_for_status()
        content = (response.json().get("message") or {}).get("content", "").strip()
        return content[:800] if content else None
    except httpx.HTTPError:
        return None


def status_reply(conn, actor) -> str:
    rows = conn.execute(
        "select kind, status, created_at from requests where requester_id = %s and status <> 'draft' order by created_at desc limit 5",
        (actor["id"],),
    ).fetchall()
    if not rows:
        return "ما عندك طلبات مرسلة بعد."
    lines = [f"{KIND_LABEL[row['kind']]}: {STATUS_LABEL[row['status']]}" for row in rows]
    return "آخر طلباتك:\n" + "\n".join(lines)


def submit_request(conn, actor, request_row) -> str:
    manager_id = actor["manager_id"]
    if request_row["kind"] == "salary" or not manager_id:
        status = "pending_hr"
        assignee = conn.execute("select id, name from employees where role = 'hr' and active order by name limit 1").fetchone()
    else:
        status = "pending_manager"
        assignee = conn.execute("select id, name from employees where id = %s", (manager_id,)).fetchone()
    if not assignee:
        return "ما لقيت شخص يستلم الموافقة. راجعي الموارد البشرية."
    conn.execute(
        "update requests set status = %s, assignee_id = %s, updated_at = now() where id = %s",
        (status, assignee["id"], request_row["id"]),
    )
    audit(conn, actor["id"], "submit_request", "request", request_row["id"], {"status": status, "kind": request_row["kind"]})
    return f"انرسل طلب {KIND_LABEL[request_row['kind']]} إلى {assignee['name']}. الحالة: {STATUS_LABEL[status]}."


@app.post("/chat")
def chat(body: ChatBody, authorization: str | None = Header(default=None)):
    text = body.text.strip()
    if not text:
        raise HTTPException(400, "اكتبي الطلب")
    with connect() as conn:
        actor = employee_by_token(conn, authorization)
        save_message(conn, actor["id"], "user", text)
        found = understand(text)
        history = recent_messages(conn, actor["id"])
        draft = open_draft(conn, actor["id"])

        if found["kind"] == "status":
            say = status_reply(conn, actor)
        elif found["kind"] == "cancel" and draft:
            conn.execute("update requests set status = 'cancelled', updated_at = now() where id = %s", (draft["id"],))
            audit(conn, actor["id"], "cancel_request", "request", draft["id"])
            say = "ألغيت المسودة."
        else:
            kind = found["kind"] or (draft["kind"] if draft else None)
            if kind in ("leave", "clearance", "salary"):
                details = apply_understanding(dict(draft["details"]) if draft else {}, found)
                if draft and draft["kind"] == kind:
                    conn.execute(
                        "update requests set details = %s, updated_at = now() where id = %s",
                        (json.dumps(details, ensure_ascii=False), draft["id"]),
                    )
                    request_id = draft["id"]
                else:
                    if draft and draft["kind"] != kind:
                        conn.execute("update requests set status = 'cancelled', updated_at = now() where id = %s", (draft["id"],))
                    request_id = secrets.token_hex(8)
                    conn.execute(
                        "insert into requests (id, kind, requester_id, status, details) values (%s,%s,%s,'draft',%s)",
                        (request_id, kind, actor["id"], json.dumps(details, ensure_ascii=False)),
                    )
                field = missing(kind, details)
                row = conn.execute("select * from requests where id = %s", (request_id,)).fetchone()
                if field:
                    local = f"تمام، طلب {KIND_LABEL[kind]}. {question(kind, field)}"
                else:
                    local = submit_request(conn, actor, row)
                say = local
                audit(conn, actor["id"], "chat_request", "request", request_id, {"kind": kind, "missing": field})
            else:
                spoken = ollama_reply(history, text, "")
                say = spoken if spoken and usable_reply(spoken, text) else "أنا فارس. قولي الطلب: إجازة، إخلاء طرف، تعريف راتب، أو متابعة طلباتك."
        save_message(conn, actor["id"], "assistant", say)
        conn.commit()
        requests = conn.execute(
            "select * from requests where requester_id = %s order by updated_at desc limit 20",
            (actor["id"],),
        ).fetchall()
        return {"say": say, "requests": [public_request(row) for row in requests]}


@app.post("/requests/{request_id}/decide")
def decide(request_id: str, body: DecisionBody, authorization: str | None = Header(default=None)):
    if body.decision not in ("approved", "rejected"):
        raise HTTPException(400, "القرار اعتماد أو رفض")
    with connect() as conn:
        actor = employee_by_token(conn, authorization)
        row = conn.execute("select * from requests where id = %s", (request_id,)).fetchone()
        if not row:
            raise HTTPException(404, "الطلب غير موجود")
        if row["status"] == "pending_manager":
            if actor["id"] != row["assignee_id"] and actor["role"] not in ("hr", "owner"):
                raise HTTPException(403, "الموافقة لمدير الطلب")
            step = "manager"
            next_status = "pending_hr" if body.decision == "approved" else "rejected"
        elif row["status"] == "pending_hr":
            if actor["role"] not in ("hr", "owner"):
                raise HTTPException(403, "اعتماد الموارد للمختص")
            step = "hr"
            next_status = "approved" if body.decision == "approved" else "rejected"
        else:
            raise HTTPException(409, "الطلب ليس بانتظار قرار")
        hr = None
        if next_status == "pending_hr":
            hr = conn.execute("select id from employees where role = 'hr' and active order by name limit 1").fetchone()
        conn.execute(
            "update requests set status = %s, assignee_id = %s, updated_at = now() where id = %s",
            (next_status, hr["id"] if hr else row["assignee_id"], request_id),
        )
        conn.execute(
            "insert into approvals (id, request_id, actor_id, step, decision, note) values (%s,%s,%s,%s,%s,%s)",
            (secrets.token_hex(8), request_id, actor["id"], step, body.decision, body.note.strip()[:500]),
        )
        audit(conn, actor["id"], "decide_request", "request", request_id, {"decision": body.decision, "step": step})
        conn.commit()
        updated = conn.execute("select * from requests where id = %s", (request_id,)).fetchone()
        return {"request": public_request(updated)}
