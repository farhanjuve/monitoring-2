"""Generate data prototipe halaman Cakupan Wilayah.

Sumber:
- SO Outstanding Urea 12 Mei 2026.XLSX (snapshot)
- master gudang aplikasi (warehouses + warehouse_plants di DB)
- referensi kode/nama kabupaten Kemendagri dari wilayah.id

Output:
- frontend/lib/cakupan-wilayah.json

Jalankan dari folder backend:
    .\\venv\\Scripts\\python.exe scripts\\generate_cakupan_wilayah.py
"""

from __future__ import annotations

import json
import re
import sys
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from sqlalchemy import text

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROOT_DIR = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import engine  # noqa: E402

SO_FILE = ROOT_DIR / "SO Outstanding Urea 12 Mei 2026.XLSX"
OUT_FILE = ROOT_DIR / "frontend" / "lib" / "cakupan-wilayah.json"
SNAPSHOT = "2026-05-12"
PROVINCES_URL = "https://wilayah.id/api/provinces.json"
REGENCIES_URL = "https://wilayah.id/api/regencies/{code}.json"


def fetch_json(url: str):
    with urllib.request.urlopen(url, timeout=30) as response:
        return json.loads(response.read().decode("utf-8"))


def clean_regency(name: str) -> str:
    value = str(name or "").strip().title()
    value = re.sub(r"^Kabupaten\s+", "", value)
    value = re.sub(r"^Kota\s+", "Kota ", value)
    return value


def to_number(value: object) -> float:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return 0.0
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def load_reference() -> tuple[dict[int, dict], dict[str, str]]:
    """Kode kabupaten Kemendagri -> nama/provinsi. Kode sama dengan skema SO."""
    provinces = {
        str(item["code"]): item["name"]
        for item in fetch_json(PROVINCES_URL).get("data", [])
    }
    regencies: dict[int, dict] = {}
    for province_code, province_name in provinces.items():
        try:
            items = fetch_json(REGENCIES_URL.format(code=province_code)).get("data", [])
        except Exception as exc:  # noqa: BLE001
            print(f"Peringatan: gagal mengambil kabupaten {province_code}: {exc}")
            continue
        for item in items:
            code = int(str(item["code"]).replace(".", ""))
            regencies[code] = {"nama": item["name"], "provinsi": province_name}
    return regencies, provinces


def main() -> None:
    try:
        reference, provinces = load_reference()
        print(f"Referensi wilayah: {len(reference)} kabupaten/kota")
    except Exception as exc:  # noqa: BLE001 - prototype boleh fallback ke nama DB
        print(f"Peringatan: gagal mengambil referensi wilayah ({exc}); memakai nama DB.")
        reference, provinces = {}, {}

    with engine.connect() as conn:
        warehouses = conn.execute(
            text(
                "SELECT id, nama_gudang, kota, kode_kab, provinsi, is_active "
                "FROM warehouses"
            )
        ).mappings().all()
        warehouse_plants = conn.execute(
            text("SELECT kode_plant, gudang_id FROM warehouse_plants")
        ).mappings().all()

    warehouse_by_id = {row["id"]: dict(row) for row in warehouses}
    plant_to_warehouse: dict[str, dict] = {}
    for row in warehouse_plants:
        warehouse = warehouse_by_id.get(row["gudang_id"])
        if warehouse:
            plant_to_warehouse[str(row["kode_plant"]).strip().upper()] = warehouse

    covered_kab = {
        int(row["kode_kab"]) for row in warehouses if row["kode_kab"] is not None
    }
    app_name_by_kab: dict[int, str] = {}
    app_prov_by_kab: dict[int, str] = {}
    for row in warehouses:
        if row["kode_kab"] is not None and row["kota"]:
            app_name_by_kab.setdefault(int(row["kode_kab"]), str(row["kota"]))
            app_prov_by_kab.setdefault(int(row["kode_kab"]), str(row["provinsi"] or ""))

    columns = [
        "Plant SO",
        "Kecamatan SO",
        "Kabupaten Distributor",
        "Provinsi Distributor",
        "Nama Distributor",
        "End User/Pengecer",
        "Outstanding SO",
        "Nomor Sales Order",
    ]
    df = pd.read_excel(SO_FILE, usecols=columns)
    df = df.rename(
        columns={
            "Plant SO": "plant_so",
            "Kecamatan SO": "kecamatan_so",
            "Kabupaten Distributor": "kabupaten_distributor",
            "Provinsi Distributor": "provinsi_distributor",
            "Nama Distributor": "nama_distributor",
            "End User/Pengecer": "end_user",
            "Outstanding SO": "outstanding",
            "Nomor Sales Order": "nomor_so",
        }
    )
    df["outstanding"] = pd.to_numeric(df["outstanding"], errors="coerce").fillna(0)
    for column in df.columns:
        if df[column].dtype == object:
            df[column] = df[column].fillna("").astype(str).str.strip()

    def dest_code(value: object) -> int | None:
        raw = str(value or "").replace(".0", "").strip()
        if len(raw) >= 4 and raw[:4].isdigit():
            return int(raw[:4])
        return None

    df["dest_code"] = df["kecamatan_so"].map(dest_code)
    df = df[df["dest_code"].notna()].copy()
    df["dest_code"] = df["dest_code"].astype(int)

    # Fallback nama/provinsi: nama gudang di DB atau modus kabupaten distributor.
    distributor_votes: dict[int, Counter] = defaultdict(Counter)
    prov_votes: dict[int, Counter] = defaultdict(Counter)
    for row in df.itertuples(index=False):
        code = int(row.dest_code)
        distributor = clean_regency(row.kabupaten_distributor)
        if distributor:
            distributor_votes[code][distributor] += 1
        province = str(row.provinsi_distributor or "").strip().title()
        if province:
            prov_votes[code][province] += 1

    names: dict[int, str] = {}
    provs: dict[int, str] = {}
    for code in df["dest_code"].unique():
        code = int(code)
        ref = reference.get(code)
        if ref:
            names[code] = clean_regency(ref["nama"])
            provs[code] = ref["provinsi"]
        else:
            fallback = distributor_votes[code].most_common(1)
            names[code] = (
                app_name_by_kab.get(code)
                or (fallback[0][0] if fallback else f"Kode {code}")
            )
            provs[code] = (
                app_prov_by_kab.get(code)
                or (prov_votes[code].most_common(1)[0][0] if prov_votes[code] else "")
                or provinces.get(str(code)[:2], "")
                or "Tidak diketahui"
            )

    buckets: dict[int, dict] = {}
    total_outstanding = 0.0
    total_rows = 0
    total_so: set[str] = set()
    cross_outstanding = 0.0
    cross_rows = 0
    cross_kab: set[int] = set()
    cross_kab_with_warehouse: set[int] = set()

    for row in df.itertuples(index=False):
        code = int(row.dest_code)
        ton = to_number(row.outstanding)
        so_number = str(row.nomor_so or "").strip()
        distributor = str(row.nama_distributor or "").strip()
        end_user = str(row.end_user or "").strip()
        plant = str(row.plant_so or "").strip().upper()
        origin = plant_to_warehouse.get(plant)
        origin_name = origin["nama_gudang"] if origin else "Tidak terpetakan"
        origin_kab = (
            int(origin["kode_kab"])
            if origin and origin["kode_kab"] is not None
            else None
        )

        bucket = buckets.setdefault(
            code,
            {
                "kode": code,
                "nama": names[code],
                "provinsi": provs[code],
                "outstanding": 0.0,
                "rows": 0,
                "so": set(),
                "distributors": set(),
                "end_users": set(),
                "origins": Counter(),
                "local_ton": 0.0,
                "cross_ton": 0.0,
            },
        )
        bucket["outstanding"] += ton
        bucket["rows"] += 1
        if so_number:
            bucket["so"].add(so_number)
        if distributor:
            bucket["distributors"].add(distributor)
        if end_user:
            bucket["end_users"].add(end_user)
        bucket["origins"][origin_name] += ton

        total_outstanding += ton
        total_rows += 1
        if so_number:
            total_so.add(so_number)

        if origin_kab is not None and origin_kab != code:
            bucket["cross_ton"] += ton
            cross_outstanding += ton
            cross_rows += 1
            cross_kab.add(code)
            if code in covered_kab:
                cross_kab_with_warehouse.add(code)
        elif origin_kab == code:
            bucket["local_ton"] += ton

    kabupaten: list[dict] = []
    for bucket in buckets.values():
        covered = bucket["kode"] in covered_kab
        if not covered:
            status = "no_warehouse"
        elif bucket["cross_ton"] > 0:
            status = "cross_region"
        else:
            status = "local"
        kabupaten.append(
            {
                "kode": bucket["kode"],
                "nama": bucket["nama"],
                "provinsi": bucket["provinsi"],
                "status": status,
                "outstanding": round(bucket["outstanding"], 1),
                "rows": bucket["rows"],
                "so": len(bucket["so"]),
                "distributor": len(bucket["distributors"]),
                "end_user": len(bucket["end_users"]),
                "origins": [
                    {"nama": name, "ton": round(ton, 1)}
                    for name, ton in bucket["origins"].most_common(3)
                ],
            }
        )

    kabupaten.sort(key=lambda item: item["outstanding"], reverse=True)

    province_buckets: dict[str, dict] = {}
    for item in kabupaten:
        province = item["provinsi"] or "Tidak diketahui"
        bucket = province_buckets.setdefault(
            province,
            {
                "nama": province,
                "outstanding": 0.0,
                "no_warehouse": 0.0,
                "no_warehouse_kabupaten": 0,
                "rows": 0,
                "kabupaten": 0,
            },
        )
        bucket["outstanding"] += item["outstanding"]
        bucket["rows"] += item["rows"]
        bucket["kabupaten"] += 1
        if item["status"] == "no_warehouse":
            bucket["no_warehouse"] += item["outstanding"]
            bucket["no_warehouse_kabupaten"] += 1

    province_rows = sorted(
        province_buckets.values(), key=lambda item: item["outstanding"], reverse=True
    )
    for item in province_rows:
        item["outstanding"] = round(item["outstanding"], 1)
        item["no_warehouse"] = round(item["no_warehouse"], 1)
        item["share_no_warehouse"] = (
            round(item["no_warehouse"] / item["outstanding"] * 100, 1)
            if item["outstanding"]
            else 0.0
        )

    no_warehouse_items = [item for item in kabupaten if item["status"] == "no_warehouse"]
    payload = {
        "snapshot": SNAPSHOT,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "source": (
            "SO Outstanding Urea 12 Mei 2026.XLSX + master gudang aplikasi; "
            "referensi wilayah Kemendagri via wilayah.id"
        ),
        "warehouseCount": len(warehouses),
        "warehouseKabupaten": len(covered_kab),
        "kpi": {
            "totalOutstanding": round(total_outstanding, 1),
            "totalRows": total_rows,
            "totalSo": len(total_so),
            "totalKabupaten": len(kabupaten),
            "noWarehouseKabupaten": len(no_warehouse_items),
            "noWarehouseOutstanding": round(
                sum(item["outstanding"] for item in no_warehouse_items), 1
            ),
            "noWarehouseRows": sum(item["rows"] for item in no_warehouse_items),
            "crossOutstanding": round(cross_outstanding, 1),
            "crossRows": cross_rows,
            "crossKabupaten": len(cross_kab),
            "crossKabupatenWithWarehouse": len(cross_kab_with_warehouse),
        },
        "provinces": province_rows,
        "kabupaten": kabupaten,
    }

    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    kpi = payload["kpi"]
    print(f"Tujuan kabupaten: {kpi['totalKabupaten']}")
    print(
        f"Tanpa gudang: {kpi['noWarehouseKabupaten']} kabupaten, "
        f"{kpi['noWarehouseOutstanding']:,.1f} ton, {kpi['noWarehouseRows']} baris"
    )
    print(
        f"Lintas kabupaten: {kpi['crossOutstanding']:,.1f} ton, "
        f"{kpi['crossRows']} baris, {kpi['crossKabupaten']} kabupaten"
    )
    print(f"Output: {OUT_FILE}")
    print("\nTop 12 tanpa gudang:")
    for item in no_warehouse_items[:12]:
        origins = ", ".join(f"{o['nama']} ({o['ton']:,.1f})" for o in item["origins"][:2])
        print(
            f"- {item['nama']} ({item['provinsi']}): {item['outstanding']:,.1f} ton "
            f"<- {origins}"
        )


if __name__ == "__main__":
    main()
