"""Backfill tujuan SO + supply point dari file snapshot ZSD_SODO.

Default-nya DRY RUN: hanya mencocokkan dan melaporkan, tidak menulis DB.
Gunakan ``--apply`` setelah migrasi ``b6e2f4a8c1d3`` dijalankan.

Pencocokan dilakukan per baris di dalam grup ``(nomor_so, material_code)``.
Urutan baris file dan DB (id ASC) sudah diverifikasi sama untuk snapshot
14 Desember 2026, sehingga kecamatan/supply point/qty SO tetap akurat.

Contoh:
    .\\venv\\Scripts\\python.exe scripts\\backfill_so_destination.py ^
        --file "C:\\Users\\achmad.farhan\\Downloads\\sodo 14.12.2026.xlsx" ^
        --tanggal 2026-12-14

    # setelah yakin:
    ... --apply
"""

from __future__ import annotations

import argparse
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Iterable

import pandas as pd
from sqlalchemy import inspect, text

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import SessionLocal, engine  # noqa: E402
from app.models.models import SAPOutstandingDO  # noqa: E402
from app.services.sap_parser import parse_kecamatan_so, parse_tanggal_so  # noqa: E402

NEW_COLUMNS = {
    "kode_kab_tujuan",
    "kecamatan_tujuan",
    "kode_supply_point",
    "nama_supply_point",
    "tanggal_so",
    "qty_so",
}

FILE_COLUMNS = [
    "Nomor Sales Order",
    "Nomor Material",
    "Kecamatan SO",
    "Kode Gudang",
    "Gudang SO Deskripsi",
    "Tanggal SO Dibuat",
    "Quantity SO",
    "Outstanding SO",
    "Plant SO",
]


@dataclass(frozen=True)
class Destination:
    kode_kab: int
    kecamatan: str | None
    supply_code: str | None
    supply_name: str | None
    tanggal_so: date | None
    qty_so: float
    outstanding: float


def normalize_text(value: object) -> str:
    if value is None:
        return ""
    return str(value).strip()


def normalize_code(value: object) -> str:
    raw = normalize_text(value)
    return raw[:-2] if raw.endswith(".0") else raw


def load_mapping(
    file_path: Path,
) -> tuple[dict[tuple[str, str], list[Destination]], dict]:
    df = pd.read_excel(file_path, sheet_name=0, usecols=FILE_COLUMNS).fillna("")
    df = df.rename(
        columns={
            "Nomor Sales Order": "so",
            "Nomor Material": "material",
            "Kecamatan SO": "kecamatan",
            "Kode Gudang": "supply_code",
            "Gudang SO Deskripsi": "supply_name",
            "Tanggal SO Dibuat": "tanggal_so",
            "Quantity SO": "qty_so",
            "Outstanding SO": "outstanding",
            "Plant SO": "plant",
        }
    )
    by_key: dict[tuple[str, str], list[Destination]] = defaultdict(list)
    multi_kab: set[tuple[str, str]] = set()
    multi_kec: set[tuple[str, str]] = set()
    multi_supply: set[tuple[str, str]] = set()
    rows_without_destination = 0

    for row in df.itertuples(index=False):
        so = normalize_code(row.so)
        if not so:
            continue
        material = normalize_code(row.material)
        kecamatan, kode_kab = parse_kecamatan_so(row.kecamatan)
        if kode_kab is None:
            rows_without_destination += 1
            continue
        supply_code = normalize_text(row.supply_code) or None
        supply_name = normalize_text(row.supply_name) or None
        if supply_code and supply_code.lower() == "nan":
            supply_code = None
        if supply_name and supply_name.lower() == "nan":
            supply_name = None
        destination = Destination(
            kode_kab=kode_kab,
            kecamatan=kecamatan,
            supply_code=supply_code,
            supply_name=supply_name,
            tanggal_so=parse_tanggal_so(row.tanggal_so),
            qty_so=float(row.qty_so) if pd.notna(row.qty_so) else 0.0,
            outstanding=float(row.outstanding) if pd.notna(row.outstanding) else 0.0,
        )
        key = (so, material)
        by_key[key].append(destination)
        if len({item.kode_kab for item in by_key[key]}) > 1:
            multi_kab.add(key)
        if len({item.kecamatan for item in by_key[key]}) > 1:
            multi_kec.add(key)
        if len({item.supply_code for item in by_key[key]}) > 1:
            multi_supply.add(key)

    stats = {
        "rows": len(df),
        "unique_so": df["so"].astype(str).str.strip().nunique(),
        "keys": len(by_key),
        "multi_kab": len(multi_kab),
        "multi_kec": len(multi_kec),
        "multi_supply": len(multi_supply),
        "rows_without_destination": rows_without_destination,
    }
    return dict(by_key), stats


def load_origin_names() -> tuple[dict[str, str], set[int]]:
    with engine.connect() as conn:
        warehouses = conn.execute(
            text("SELECT id, nama_gudang, kode_kab FROM warehouses")
        ).mappings().all()
        plants = conn.execute(
            text("SELECT kode_plant, gudang_id FROM warehouse_plants")
        ).mappings().all()
    warehouse_by_id = {row["id"]: dict(row) for row in warehouses}
    plant_to_name: dict[str, str] = {}
    for row in plants:
        warehouse = warehouse_by_id.get(row["gudang_id"])
        if warehouse:
            plant_to_name[str(row["kode_plant"]).strip().upper()] = warehouse["nama_gudang"]
    covered = {
        int(row["kode_kab"]) for row in warehouses if row["kode_kab"] is not None
    }
    return plant_to_name, covered


def run_dry_run(
    tanggal: date,
    by_key: dict[tuple[str, str], list[Destination]],
    mapping_stats: dict,
) -> list[dict]:
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT id, nomor_so, material_code, kode_plant, outstanding_qty "
                "FROM sap_outstanding_do WHERE tanggal = :tanggal ORDER BY id ASC"
            ),
            {"tanggal": tanggal},
        ).mappings().all()

    db_by_key: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for row in rows:
        key = (
            normalize_code(row["nomor_so"]),
            normalize_code(row["material_code"]),
        )
        db_by_key[key].append(dict(row))

    plant_to_name, covered = load_origin_names()
    matched: list[dict] = []
    unmatched: list[dict] = []
    grouped: dict[int, dict] = {}
    order_paired_keys = 0
    sequence_mismatch: list[tuple[str, str]] = []
    fallback_keys = 0

    for key in set(by_key) | set(db_by_key):
        file_rows = by_key.get(key, [])
        db_rows = db_by_key.get(key, [])
        if not file_rows:
            unmatched.extend(db_rows)
            continue
        if not db_rows:
            continue

        if len(file_rows) == len(db_rows):
            order_paired_keys += 1
            pairs = list(zip(db_rows, file_rows))
            file_outstanding = [item.outstanding for item in file_rows]
            db_outstanding = [float(row["outstanding_qty"] or 0.0) for row in db_rows]
            if any(
                abs(file_value - db_value) > 0.001
                for file_value, db_value in zip(file_outstanding, db_outstanding)
            ):
                sequence_mismatch.append(key)
        else:
            # Fallback aman: kabupaten sering tetap sama, field lain hanya
            # dipakai bila nilainya tunggal.
            fallback_keys += 1
            destinations = file_rows
            kode_kabs = {item.kode_kab for item in destinations}
            if len(kode_kabs) != 1:
                unmatched.extend(db_rows)
                continue
            kecamatan = {item.kecamatan for item in destinations}
            supply_code = {item.supply_code for item in destinations}
            supply_name = {item.supply_name for item in destinations}
            tanggal_so = {item.tanggal_so for item in destinations}
            qty_so = {item.qty_so for item in destinations}
            single = Destination(
                kode_kab=next(iter(kode_kabs)),
                kecamatan=next(iter(kecamatan)) if len(kecamatan) == 1 else None,
                supply_code=next(iter(supply_code)) if len(supply_code) == 1 else None,
                supply_name=next(iter(supply_name)) if len(supply_name) == 1 else None,
                tanggal_so=next(iter(tanggal_so)) if len(tanggal_so) == 1 else None,
                qty_so=next(iter(qty_so)) if len(qty_so) == 1 else None,
                outstanding=0.0,
            )
            pairs = [(row, single) for row in db_rows]

        for db_row, destination in pairs:
            matched.append(
                {
                    "id": db_row["id"],
                    "kode_plant": db_row["kode_plant"],
                    "outstanding": float(db_row["outstanding_qty"] or 0.0),
                    "destination": destination,
                }
            )
            bucket = grouped.setdefault(
                destination.kode_kab,
                {"ton": 0.0, "rows": 0, "origins": Counter()},
            )
            bucket["ton"] += float(db_row["outstanding_qty"] or 0.0)
            bucket["rows"] += 1
            bucket["origins"][
                plant_to_name.get(
                    str(db_row["kode_plant"]).strip().upper(), "Tidak terpetakan"
                )
            ] += float(db_row["outstanding_qty"] or 0.0)

    no_warehouse = {
        kode: bucket for kode, bucket in grouped.items() if kode not in covered
    }
    no_wh_ton = sum(bucket["ton"] for bucket in no_warehouse.values())
    matched_ton = sum(item["outstanding"] for item in matched)

    print(
        f"File: {mapping_stats['rows']} baris, {mapping_stats['unique_so']} SO, "
        f"{mapping_stats['keys']} kunci (SO, material)"
    )
    print(
        f"Konflik kabupaten: {mapping_stats['multi_kab']} kunci; "
        f"kecamatan: {mapping_stats['multi_kec']} kunci; "
        f"supply point: {mapping_stats['multi_supply']} kunci"
    )
    print(
        f"Baris file tanpa kode kecamatan: {mapping_stats['rows_without_destination']}"
    )
    print(
        f"DB {tanggal}: {len(rows)} baris, cocok: {len(matched)}, "
        f"tanpa padanan: {len(unmatched)}, key dipasangkan berurutan: {order_paired_keys}, "
        f"fallback: {fallback_keys}"
    )
    if sequence_mismatch:
        print(f"Peringatan: {len(sequence_mismatch)} key punya urutan outstanding berbeda.")
    print(f"Outstanding yang akan terisi tujuan: {matched_ton:,.1f} t")
    print(
        f"Tanpa gudang: {len(no_warehouse)} kabupaten, "
        f"{sum(b['rows'] for b in no_warehouse.values())} baris, {no_wh_ton:,.1f} t"
    )
    if unmatched[:5]:
        print(
            "Contoh tidak cocok:",
            [
                {"so": item.get("nomor_so"), "material": item.get("material_code")}
                for item in unmatched[:5]
            ],
        )
    if no_warehouse:
        print("\nTop kabupaten tanpa gudang:")
        for kode, bucket in sorted(
            no_warehouse.items(), key=lambda item: item[1]["ton"], reverse=True
        )[:12]:
            origins = ", ".join(
                f"{name} ({ton:,.1f})"
                for name, ton in bucket["origins"].most_common(2)
            )
            print(f"- {kode}: {bucket['ton']:,.1f} t ({bucket['rows']} baris) <- {origins}")

    return matched


def apply_updates(matched: Iterable[dict]) -> int:
    columns = {
        column["name"]
        for column in inspect(engine).get_columns("sap_outstanding_do")
    }
    missing = NEW_COLUMNS - columns
    if missing:
        raise SystemExit(
            "Kolom baru belum ada: "
            + ", ".join(sorted(missing))
            + ". Jalankan `alembic upgrade head` dulu."
        )

    updates = []
    for item in matched:
        destination: Destination = item["destination"]
        updates.append(
            {
                "id": item["id"],
                "kode_kab_tujuan": destination.kode_kab,
                "kecamatan_tujuan": destination.kecamatan,
                "kode_supply_point": destination.supply_code,
                "nama_supply_point": destination.supply_name,
                "tanggal_so": destination.tanggal_so,
                "qty_so": destination.qty_so,
            }
        )

    session = SessionLocal()
    try:
        for start in range(0, len(updates), 1000):
            session.bulk_update_mappings(
                SAPOutstandingDO, updates[start : start + 1000]
            )
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
    return len(updates)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--file",
        default=r"C:\Users\achmad.farhan\Downloads\sodo 14.12.2026.xlsx",
        help="Path file snapshot ZSD_SODO",
    )
    parser.add_argument(
        "--tanggal",
        default="2026-12-14",
        help="Tanggal snapshot di DB (YYYY-MM-DD)",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Tulis perubahan ke DB. Tanpa flag ini hanya dry-run.",
    )
    args = parser.parse_args()

    file_path = Path(args.file)
    if not file_path.is_file():
        raise SystemExit(f"File tidak ditemukan: {file_path}")
    tanggal = date.fromisoformat(args.tanggal)

    by_key, mapping_stats = load_mapping(file_path)
    matched = run_dry_run(tanggal, by_key, mapping_stats)

    if not args.apply:
        print("\nDRY RUN — tidak ada perubahan DB. Tambahkan --apply untuk menulis.")
        return

    updated = apply_updates(matched)
    print(f"\nSelesai. {updated} baris diperbarui (outstanding tidak diubah).")


if __name__ == "__main__":
    main()
