from __future__ import annotations

import os
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

from .auth import hash_password

SCHEMA = (Path(__file__).parent / "schema.sql").read_text()

SEED = [
    ("owner-1", "owner@alfarisgrp.com", "سعيد الهاجري", "1001", "رئيس مجلس الإدارة", "الإدارة", None, "owner"),
    ("hr-1", "hr@alfarisgrp.com", "موارد بشرية", "1002", "أخصائي موارد", "الموارد البشرية", "owner-1", "hr"),
    ("mgr-1", "lamia.abdullah@alfarisgrp.com", "لمياء عبدالله", "1104", "مديرة التقنية", "التقنية", "hr-1", "manager"),
    ("emp-1", "shahad.alqahtani@alfarisgrp.com", "شهد القحطاني", "1208", "موظفة", "التقنية", "mgr-1", "employee"),
]


def connect():
    return psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row)


def migrate() -> None:
    with connect() as conn:
        conn.execute(SCHEMA)
        conn.commit()


def seed(password: str) -> None:
    stored = hash_password(password)
    with connect() as conn:
        count = conn.execute("select count(*) as count from employees").fetchone()["count"]
        if count:
            return
        for row in SEED:
            conn.execute(
                """insert into employees
                   (id, email, name, employee_number, title, department, manager_id, role, password_hash)
                   values (%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (*row, stored),
            )
        conn.commit()
