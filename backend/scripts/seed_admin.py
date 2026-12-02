"""Buat atau reset user admin pertama.

Jalankan dari folder backend:

    python scripts/seed_admin.py
    python scripts/seed_admin.py --reset

Env opsional: ADMIN_EMAIL, ADMIN_NAME, ADMIN_PASSWORD.
Kalau ADMIN_PASSWORD tidak diisi, script membuat password acak dan mencetaknya
sekali. Simpan password itu; tidak ditampilkan lagi.
"""

import argparse
import os
import secrets
import sys
from pathlib import Path

# Biar `app.*` bisa diimpor walau script dijalankan dari folder lain.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.database import SessionLocal
from app.core.security import get_password_hash
from app.models.models import User

DEFAULT_EMAIL = "admin@pupuk.local"
DEFAULT_NAME = "Administrator"


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed/reset admin awal.")
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Ganti password user yang sudah ada (default: tidak mengubah apa pun).",
    )
    args = parser.parse_args()

    email = os.getenv("ADMIN_EMAIL", DEFAULT_EMAIL).strip().lower()
    nama = os.getenv("ADMIN_NAME", DEFAULT_NAME).strip() or DEFAULT_NAME
    password = os.getenv("ADMIN_PASSWORD") or secrets.token_urlsafe(9)

    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == email).first()

        if user and not args.reset:
            print(f"Admin sudah ada: {email} (id={user.id}, role={user.role}).")
            print("Jalankan dengan --reset kalau ingin mengganti password.")
            return

        if user:
            user.nama = nama
            user.hashed_pw = get_password_hash(password)
            user.role = "admin"
            user.is_active = True
            db.commit()
            print(f"Password direset untuk: {email} (id={user.id}).")
        else:
            user = User(
                email=email,
                nama=nama,
                hashed_pw=get_password_hash(password),
                role="admin",
                is_active=True,
            )
            db.add(user)
            db.commit()
            db.refresh(user)
            print(f"Admin dibuat: {email} (id={user.id}).")

        print(f"Password: {password}")
        print("Simpan password ini; tidak ditampilkan lagi.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
