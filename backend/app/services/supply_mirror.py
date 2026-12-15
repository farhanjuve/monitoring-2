"""Mapping kabupaten tujuan tanpa gudang ke gudang/kabupaten penyuplai.

Dipakai oleh peta kabupaten untuk mengisi wilayah abu-abu: wilayah yang
tidak punya gudang di master tetap diwarnai memakai kondisi stok gudang
penyuplainya. Angka ini hanya untuk tampilan peta; tidak ikut KPI/ranking
stok nasional agar tidak double count.
"""

from __future__ import annotations

from typing import Iterable

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.models import SAPOutstandingDO, Warehouse, WarehousePlant


def build_supply_mirror(
    db: Session,
    tanggal,
    produk: Iterable[str] = (),
    subsidi: str = "SEMUA",
    allowed_gudang_ids: set[int] | None = None,
) -> dict:
    if tanggal is None:
        return _empty()
    query = (
        db.query(
            SAPOutstandingDO.kode_kab_tujuan.label("kode_kab"),
            WarehousePlant.gudang_id.label("gudang_id"),
            Warehouse.nama_gudang.label("nama_gudang"),
            Warehouse.kota.label("kota"),
            Warehouse.provinsi.label("provinsi"),
            func.coalesce(func.sum(SAPOutstandingDO.qty_so), 0.0).label("qty_so"),
            func.coalesce(
                func.sum(SAPOutstandingDO.outstanding_qty), 0.0
            ).label("outstanding"),
        )
        .join(
            WarehousePlant,
            WarehousePlant.kode_plant == SAPOutstandingDO.kode_plant,
        )
        .join(Warehouse, Warehouse.id == WarehousePlant.gudang_id)
        .filter(
            SAPOutstandingDO.tanggal == tanggal,
            SAPOutstandingDO.kode_kab_tujuan.isnot(None),
        )
    )

    produk_list = [item for item in produk if item]
    if produk_list:
        query = query.filter(SAPOutstandingDO.jenis_pupuk.in_(produk_list))
    if subsidi == "SUBSIDI":
        query = query.filter(SAPOutstandingDO.jenis_pupuk != "Non Subsidi")
    elif subsidi == "NON_SUBSIDI":
        query = query.filter(SAPOutstandingDO.jenis_pupuk == "Non Subsidi")
    if allowed_gudang_ids is not None:
        if not allowed_gudang_ids:
            return _empty()
        query = query.filter(WarehousePlant.gudang_id.in_(allowed_gudang_ids))

    rows = query.group_by(
        SAPOutstandingDO.kode_kab_tujuan,
        WarehousePlant.gudang_id,
        Warehouse.nama_gudang,
        Warehouse.kota,
        Warehouse.provinsi,
    ).all()

    covered = {
        int(kode)
        for (kode,) in db.query(Warehouse.kode_kab)
        .filter(Warehouse.kode_kab.isnot(None))
        .distinct()
        .all()
    }

    per_destination: dict[int, list[dict]] = {}
    for row in rows:
        kode = int(row.kode_kab)
        if kode <= 0 or kode in covered:
            continue
        metric = float(row.qty_so or 0.0) or float(row.outstanding or 0.0)
        per_destination.setdefault(kode, []).append(
            {
                "gudang_id": row.gudang_id,
                "nama_gudang": row.nama_gudang,
                "kota": row.kota,
                "provinsi": row.provinsi,
                "qty_so": float(row.qty_so or 0.0),
                "outstanding": float(row.outstanding or 0.0),
                "metric": metric,
            }
        )

    by_kode: dict[str, dict] = {}
    total_outstanding = 0.0
    for kode, items in per_destination.items():
        items.sort(key=lambda item: (-item["metric"], item["gudang_id"]))
        top = items[0]
        total_metric = sum(item["metric"] for item in items)
        total_qty = sum(item["qty_so"] for item in items)
        total_out = sum(item["outstanding"] for item in items)
        total_outstanding += total_out
        by_kode[str(kode)] = {
            "kode_kab_tujuan": kode,
            "gudang_id": top["gudang_id"],
            "nama_gudang": top["nama_gudang"],
            "kota": top["kota"],
            "provinsi": top["provinsi"],
            "qty_so": round(total_qty, 1),
            "outstanding": round(total_out, 1),
            "share": round(top["metric"] / total_metric, 4)
            if total_metric
            else 0.0,
            "suppliers": len(items),
        }

    return {
        "tanggal_so": tanggal.isoformat() if tanggal else None,
        "by_kode_kab": by_kode,
        "total_kabupaten": len(by_kode),
        "total_outstanding": round(total_outstanding, 1),
    }


def _empty() -> dict:
    return {
        "tanggal_so": None,
        "by_kode_kab": {},
        "total_kabupaten": 0,
        "total_outstanding": 0.0,
    }
