"""Endpoint agregasi untuk halaman /peta-kabupaten.

Satu panggilan mengembalikan KPI, level provinsi/kabupaten/gudang, ranking,
dan Stok Pabrik dari filter yang sama. Dengan begitu peta, KPI, dan ranking
tidak mungkin memakai angka yang berbeda.
"""

from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.kapasitas import load_kapasitas
from app.models.models import (
    SAPOutstandingDO,
    SAPStock,
    StockCalculation,
    Warehouse,
    WarehouseAnper,
    WarehousePlant,
)
from app.services.peta_aggregate import (
    DEFAULT_THRESHOLDS,
    FilterPeta,
    aggregate_peta,
    load_peta_data,
    normalize_subsidi,
)
from app.services.supply_mirror import build_supply_mirror

router = APIRouter()


def _split(value: Optional[str]) -> frozenset[str]:
    if not value:
        return frozenset()
    return frozenset(
        bagian.strip() for bagian in value.split(",") if bagian.strip()
    )


@router.get("/aggregate")
def get_aggregate(
    tanggal: Optional[date] = None,
    produk: Optional[str] = Query(None, description="Daftar kategori dipisah koma"),
    subsidi: str = Query("SEMUA", description="SEMUA | SUBSIDI | NON_SUBSIDI"),
    anper: Optional[str] = Query(None, description="Daftar Anper dipisah koma"),
    lini: Optional[str] = Query(None, description="Belum tersedia"),
    provinsi: Optional[str] = None,
    kabupaten: Optional[str] = None,
    gudang_id: Optional[int] = None,
    indikator: str = "keterisian_admin",
    lega: float = DEFAULT_THRESHOLDS[0],
    waspada: float = DEFAULT_THRESHOLDS[1],
    kritis: float = DEFAULT_THRESHOLDS[2],
    db: Session = Depends(get_db),
):
    """Agregasi dashboard peta untuk satu tanggal dan satu set filter."""
    if not tanggal:
        tanggal = db.query(func.max(SAPStock.tanggal)).scalar()
    if not tanggal:
        raise HTTPException(status_code=404, detail="Belum ada data stok SAP.")

    gudangs, plant_stocks, produk_tersedia, anper_tersedia = load_peta_data(db, tanggal)
    filt = FilterPeta(
        produk=_split(produk),
        subsidi=normalize_subsidi(subsidi),
        anper=_split(anper),
        lini=_split(lini),
        provinsi=provinsi,
        kabupaten=kabupaten,
        gudang_id=gudang_id,
        indikator=indikator,
        thresholds=(lega, waspada, kritis),
    )
    hasil = aggregate_peta(
        gudangs,
        plant_stocks,
        filt,
        produk_tersedia=produk_tersedia,
        anper_tersedia=anper_tersedia,
    )
    tanggal_so = (
        db.query(func.max(SAPOutstandingDO.tanggal))
        .filter(SAPOutstandingDO.tanggal <= tanggal)
        .scalar()
    )
    hasil["mirror"] = build_supply_mirror(
        db,
        tanggal_so,
        filt.produk,
        filt.subsidi,
        {gudang.id for gudang in gudangs},
    )
    hasil["tanggal"] = tanggal.isoformat()
    return hasil


@router.get("/trend")
def get_trend(
    level: str = Query("nasional", pattern="^(nasional|kabupaten)$"),
    provinsi: Optional[str] = None,
    kota: Optional[str] = None,
    produk: Optional[str] = Query(None, description="Daftar kategori dipisah koma"),
    subsidi: str = Query("SEMUA", description="SEMUA | SUBSIDI | NON_SUBSIDI"),
    anper: Optional[str] = Query(None, description="Daftar Anper dipisah koma"),
    tanggal_akhir: Optional[date] = None,
    limit: int = Query(14, ge=2, le=30),
    db: Session = Depends(get_db),
):
    """Tren keterisian untuk nasional atau satu kabupaten/kota.

    Memakai ``StockCalculation`` supaya ringan. Filter produk/subsidi mengikuti
    grup tampilan yang sama dengan peta; kapasitas memakai master saat ini.
    """
    if level == "kabupaten" and (not provinsi or not kota):
        raise HTTPException(
            status_code=400,
            detail="provinsi dan kota wajib diisi untuk level kabupaten.",
        )

    scope = db.query(Warehouse.id).filter(
        Warehouse.is_active == True,
        Warehouse.is_national_included == True,
    )
    if level == "kabupaten":
        scope = scope.filter(
            Warehouse.provinsi == provinsi,
            Warehouse.kota == kota,
        )

    anper_list = _split(anper)
    if anper_list:
        scope = (
            scope.join(WarehouseAnper, WarehouseAnper.gudang_id == Warehouse.id)
            .filter(WarehouseAnper.anper.in_(anper_list))
            .distinct()
        )

    gudang_ids = [row[0] for row in scope.all()]

    kapasitas_map = load_kapasitas(db)
    capacity = 0.0
    if gudang_ids:
        plants = (
            db.query(WarehousePlant.kode_plant)
            .filter(WarehousePlant.gudang_id.in_(gudang_ids))
            .all()
        )
        capacity = sum(float(kapasitas_map.get(row[0], 0.0)) for row in plants)

    if not tanggal_akhir:
        tanggal_akhir = db.query(func.max(SAPStock.tanggal)).scalar()
    if not tanggal_akhir:
        raise HTTPException(status_code=404, detail="Belum ada data stok SAP.")

    date_rows = (
        db.query(SAPStock.tanggal)
        .filter(SAPStock.tanggal <= tanggal_akhir)
        .distinct()
        .order_by(SAPStock.tanggal.desc())
        .limit(limit)
        .all()
    )
    dates = sorted({row[0] for row in date_rows})
    if not dates:
        raise HTTPException(
            status_code=404, detail="Belum ada snapshot untuk rentang ini."
        )

    produk_list = _split(produk)
    subsidi_norm = normalize_subsidi(subsidi)

    stock_query = db.query(
        StockCalculation.tanggal,
        func.coalesce(func.sum(StockCalculation.stok_admin), 0.0).label("stok_admin"),
        func.coalesce(func.sum(StockCalculation.stok_fisik), 0.0).label("stok_fisik"),
        func.coalesce(func.sum(StockCalculation.intransit), 0.0).label("intransit"),
        func.coalesce(func.sum(StockCalculation.outstanding_so), 0.0).label(
            "outstanding_so"
        ),
    ).filter(
        StockCalculation.gudang_id.in_(gudang_ids),
        StockCalculation.tanggal.in_(dates),
    )
    if produk_list:
        stock_query = stock_query.filter(
            StockCalculation.tipe_pupuk.in_(produk_list)
        )
    if subsidi_norm == "SUBSIDI":
        stock_query = stock_query.filter(
            StockCalculation.tipe_pupuk != "Non Subsidi"
        )
    elif subsidi_norm == "NON_SUBSIDI":
        stock_query = stock_query.filter(
            StockCalculation.tipe_pupuk == "Non Subsidi"
        )

    rows_by_date = {
        row.tanggal: row
        for row in stock_query.group_by(StockCalculation.tanggal).all()
    }

    points = []
    for tanggal in dates:
        row = rows_by_date.get(tanggal)
        stok_admin = float(row.stok_admin) if row else 0.0
        stok_fisik = float(row.stok_fisik) if row else 0.0
        intransit = float(row.intransit) if row else 0.0
        outstanding_so = float(row.outstanding_so) if row else 0.0
        total_stok = stok_fisik + intransit
        points.append(
            {
                "tanggal": tanggal.isoformat(),
                "stok_admin": stok_admin,
                "stok_fisik": stok_fisik,
                "intransit": intransit,
                "outstanding_so": outstanding_so,
                "keterisian_admin": (stok_admin / capacity)
                if capacity > 0
                else None,
                "keterisian_fisik": (stok_fisik / capacity)
                if capacity > 0
                else None,
                "keterisian_total": (total_stok / capacity)
                if capacity > 0
                else None,
            }
        )

    return {
        "level": level,
        "label": "Nasional" if level == "nasional" else kota,
        "provinsi": provinsi,
        "kota": kota,
        "kapasitas": capacity,
        "produk": sorted(produk_list),
        "subsidi": subsidi_norm,
        "points": points,
    }
