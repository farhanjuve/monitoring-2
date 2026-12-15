from datetime import date, datetime
from sqlalchemy import Column, Integer, String, Float, Boolean, Date, DateTime, ForeignKey, Text, UniqueConstraint, Index
from sqlalchemy.orm import declarative_base, relationship
from sqlalchemy.sql import func

Base = declarative_base()

class Warehouse(Base):
    __tablename__ = "warehouses"
    
    id = Column(Integer, primary_key=True, index=True)
    nama_gudang = Column(String(200), index=True)
    kota = Column(String(100))
    kode_kab = Column(Integer, index=True)
    provinsi = Column(String(100))
    is_active = Column(Boolean, default=True)
    # Apakah gudang ikut dihitung pada laporan keterisian nasional. Dipisahkan
    # dari is_active agar gudang tetap aktif tetapi bisa dikecualikan (mis.
    # gudang lini pabrik/pelabuhan).
    is_national_included = Column(Boolean, default=True, nullable=False, server_default="1")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

class WarehousePlant(Base):
    __tablename__ = "warehouse_plants"
    
    id = Column(Integer, primary_key=True, index=True)
    gudang_id = Column(Integer, ForeignKey("warehouses.id", ondelete="CASCADE"), index=True, nullable=False)
    kode_plant = Column(String(10), unique=True, index=True, nullable=False)

    warehouse = relationship("Warehouse", backref="plants")

class WarehouseAnper(Base):
    """Anper (alokasi barang per jenis layanan) yang dilayani satu gudang.

    Satu gudang bisa melayani beberapa Anper (mis. PIM dan PKT). Kapasitas
    Anper disimpan terpisah dari `plant_capacity` karena CSV sumber
    mengalokasikan kapasitas per Anper, sedangkan keterisian resmi memakai
    kapasitas fisik gudang (lihat `peta_aggregate`).
    """

    __tablename__ = "warehouse_anper"
    __table_args__ = (
        UniqueConstraint("gudang_id", "anper", name="uq_warehouse_anper"),
    )

    id = Column(Integer, primary_key=True, index=True)
    gudang_id = Column(
        Integer,
        ForeignKey("warehouses.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    anper = Column(String(10), index=True, nullable=False)
    kapasitas_ton = Column(Float, nullable=True)

    warehouse = relationship("Warehouse", backref="anper_allocations")


class PlantCapacity(Base):
    """Kapasitas gudang per kode plant (ton).

    Disimpan terpisah dari `warehouse_plants` karena satu kode plant bisa belum
    terpetakan ke gudang mana pun, namun kapasitasnya tetap harus tersedia saat
    plant itu dipetakan kemudian.
    """

    __tablename__ = "plant_capacity"

    kode_plant = Column(String(10), primary_key=True)
    kapasitas_ton = Column(Float, default=0.0, nullable=False)
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class AuditLog(Base):
    """Jejak perubahan data penting (mis. kapasitas gudang).

    Aplikasi belum memakai autentikasi untuk endpoint tulis, jadi `aktor`
    boleh kosong (anonim).
    """

    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    aktor = Column(String(100), nullable=True)
    aksi = Column(String(50), nullable=False)
    entitas = Column(String(50), nullable=False)
    entitas_id = Column(String(50), nullable=True)
    detail = Column(Text, nullable=True)

class SafetyStock(Base):
    __tablename__ = "safety_stock"
    __table_args__ = (UniqueConstraint("kode_kab", "bulan", "tahun", name="uq_safety_kodekab_bulan_tahun"),)

    id = Column(Integer, primary_key=True, index=True)
    kode_kab = Column(Integer, index=True, nullable=False)
    kabupaten = Column(String(100))
    provinsi = Column(String(100))
    bulan = Column(Integer, nullable=False)
    tahun = Column(Integer, nullable=False)
    ss_urea = Column(Float, default=0.0)
    ss_npk = Column(Float, default=0.0)
    ss_npk_kakao = Column(Float, default=0.0)
    ss_za = Column(Float, default=0.0)
    ss_sp36 = Column(Float, default=0.0)
    ss_organik = Column(Float, default=0.0)
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

class AreaGrouping(Base):
    __tablename__ = "area_grouping"
    __table_args__ = (UniqueConstraint('kode_kab', 'gudang_id', name='uq_area_grouping_kab_gudang'),)
    
    id = Column(Integer, primary_key=True, index=True)
    kode_kab = Column(Integer, index=True, nullable=False)
    kabupaten = Column(String(100))
    provinsi = Column(String(100))
    gudang_id = Column(Integer, ForeignKey("warehouses.id"), index=True, nullable=False)
    is_configured = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

class SAPStock(Base):
    __tablename__ = "sap_stock"
    __table_args__ = (Index('ix_sap_stock_tanggal_plant_jenis', 'tanggal', 'kode_plant', 'jenis_pupuk'),)
    
    id = Column(Integer, primary_key=True, index=True)
    tanggal = Column(Date, index=True, nullable=False)
    kode_plant = Column(String(10), index=True, nullable=False)
    jenis_pupuk = Column(String(20), nullable=False)
    material_code = Column(String(20), nullable=True)
    material_desc = Column(String(200), nullable=True)
    storage_location = Column(String(10), nullable=True)
    unrestricted = Column(Float, default=0.0)
    intransit = Column(Float, default=0.0)
    # Alias lama untuk kolom "Transit and Transfer" yang sekarang menjadi
    # intransit. Nilainya selalu sama dengan intransit.
    transit_transfer = Column(Float, default=0.0)

class SAPOutstandingDO(Base):
    __tablename__ = "sap_outstanding_do"
    __table_args__ = (
        Index('ix_sap_do_tanggal_plant_jenis', 'tanggal', 'kode_plant', 'jenis_pupuk'),
        Index('ix_sap_do_tanggal_kab_tujuan', 'tanggal', 'kode_kab_tujuan'),
        Index('ix_sap_do_kab_tujuan', 'kode_kab_tujuan'),
    )
    
    id = Column(Integer, primary_key=True, index=True)
    tanggal = Column(Date, index=True, nullable=False)
    kode_plant = Column(String(10), index=True, nullable=False)
    jenis_pupuk = Column(String(20), nullable=False)
    # Nomor material SAP. Null pada data lama yang diunggah sebelum kolom ini
    # ada; filter produk/subsidi untuk SO memerlukan kolom ini.
    material_code = Column(String(20), nullable=True)
    nomor_so = Column(String(30), nullable=True)
    outstanding_qty = Column(Float, default=0.0)
    status_so = Column(String(50), nullable=True)

    # Tujuan SO dari kolom "Kecamatan SO" (kode 6 digit; 4 digit pertama
    # adalah kabupaten/kota) dan supply point dari "Kode Gudang"/"Gudang SO".
    # Null pada data lama yang belum dibackfill.
    kode_kab_tujuan = Column(Integer, nullable=True)
    kecamatan_tujuan = Column(String(10), nullable=True)
    kode_supply_point = Column(String(20), nullable=True)
    nama_supply_point = Column(String(200), nullable=True)
    tanggal_so = Column(Date, nullable=True)
    qty_so = Column(Float, nullable=True)

class SAPUpload(Base):
    __tablename__ = "sap_uploads"
    
    id = Column(Integer, primary_key=True, index=True)
    jenis_file = Column(String(20), nullable=False)  # 'MB52' or 'ZSD_SODO'
    tanggal_data = Column(Date, nullable=False)
    filename = Column(String(300), nullable=False)
    jumlah_baris = Column(Integer, default=0)
    status = Column(String(20), default="success")  # 'success', 'failed', 'processing'
    error_message = Column(Text, nullable=True)
    uploaded_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class StockCalculation(Base):
    __tablename__ = "stock_calculations"
    __table_args__ = (UniqueConstraint('tanggal', 'gudang_id', 'tipe_pupuk', name='uq_stock_calc_tanggal_gudang_tipe'),)
    
    id = Column(Integer, primary_key=True, index=True)
    tanggal = Column(Date, index=True, nullable=False)
    gudang_id = Column(Integer, ForeignKey("warehouses.id"), index=True, nullable=False)
    tipe_pupuk = Column(String(20), index=True, nullable=False)
    stok_fisik = Column(Float, default=0.0)
    outstanding_so = Column(Float, default=0.0)
    stok_admin_tanpa_intransit = Column(Float, default=0.0)
    intransit = Column(Float, default=0.0)
    stok_admin = Column(Float, default=0.0)
    transit_transfer = Column(Float, default=0.0)
    calculated_at = Column(DateTime(timezone=True), server_default=func.now())
    
    warehouse = relationship("Warehouse", backref="stock_calculations")

    @property
    def nama_gudang(self):
        return self.warehouse.nama_gudang if self.warehouse else None

    @property
    def kota(self):
        return self.warehouse.kota if self.warehouse else None

    @property
    def is_national_included(self):
        """Ikut perhitungan nasional? Diambil dari master gudang."""
        return bool(self.warehouse.is_national_included) if self.warehouse else True

    @property
    def provinsi(self):
        return self.warehouse.provinsi if self.warehouse else None

    @property
    def kode_plants(self):
        if self.warehouse and self.warehouse.plants:
            return "/".join(sorted([p.kode_plant for p in self.warehouse.plants]))
        return ""

    @property
    def is_active(self):
        return bool(self.warehouse.is_active) if self.warehouse else True

class Photo(Base):
    __tablename__ = "photos"
    __table_args__ = (Index('ix_photos_tanggal_gudang', 'tanggal', 'gudang_id'),)
    
    id = Column(Integer, primary_key=True, index=True)
    tanggal = Column(Date, index=True, nullable=False)
    gudang_id = Column(Integer, ForeignKey("warehouses.id"), index=True, nullable=False)
    filename = Column(String(200), nullable=False)
    r2_key = Column(String(300), nullable=False)
    r2_url = Column(Text, nullable=False)
    feed_number = Column(Integer, nullable=False)
    file_size_kb = Column(Integer, nullable=True)
    uploaded_at = Column(DateTime(timezone=True), server_default=func.now())

class User(Base):
    __tablename__ = "users"
    
    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(100), unique=True, index=True, nullable=False)
    nama = Column(String(100), nullable=False)
    hashed_pw = Column(String(200), nullable=False)
    role = Column(String(20), default="viewer")
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class FCMToken(Base):
    __tablename__ = "fcm_tokens"
    
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    token = Column(Text, nullable=False)
    device_info = Column(String(200), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

class NotificationLog(Base):
    __tablename__ = "notification_log"
    
    id = Column(Integer, primary_key=True, index=True)
    tanggal = Column(Date, nullable=False)
    kode_kab = Column(Integer, nullable=False)
    kabupaten = Column(String(100))
    provinsi = Column(String(100))
    jenis_pupuk = Column(String(20))
    stok_tersedia = Column(Float)
    safety_stock = Column(Float)
    pct_of_ss = Column(Float)
    sent_at = Column(DateTime(timezone=True), server_default=func.now())
    fcm_success = Column(Integer, default=0)

class SlidePreset(Base):
    __tablename__ = "slide_presets"
    
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), nullable=False)
    warehouse_ids = Column(Text, nullable=False)  # JSON array of ints
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class GeneratedSlide(Base):
    __tablename__ = "generated_slides"
    
    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String(300), nullable=False)
    tanggal = Column(Date, nullable=False)
    warehouse_ids = Column(Text, nullable=False)  # JSON array of ints
    gudang_count = Column(Integer, default=0)
    slide_count = Column(Integer, default=0)
    file_path = Column(String(500), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class IndigoReport(Base):
    __tablename__ = "indigo_reports"
    
    id = Column(Integer, primary_key=True, index=True)
    periode = Column(String(7), index=True, nullable=False)  # YYYY-MM
    sap_filename = Column(String(300), nullable=False)
    indigo_filename = Column(String(300), nullable=False)
    sap_do_count = Column(Integer, default=0)
    indigo_do_count = Column(Integer, default=0)
    matched_count = Column(Integer, default=0)
    realization_pct = Column(Float, default=0.0)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class IndigoDO(Base):
    __tablename__ = "indigo_do_records"
    __table_args__ = (
        Index('ix_indigo_do_periode_ekspeditur', 'periode', 'ekspeditur'),
        Index('ix_indigo_do_periode_asal', 'periode', 'plant_asal'),
        Index('ix_indigo_do_periode_tujuan', 'periode', 'plant_tujuan'),
    )
    
    id = Column(Integer, primary_key=True, index=True)
    report_id = Column(Integer, ForeignKey("indigo_reports.id", ondelete="CASCADE"), index=True, nullable=False)
    periode = Column(String(7), index=True, nullable=False)
    no_do = Column(String(40), index=True, nullable=False)
    ekspeditur = Column(String(200), index=True)
    plant_asal = Column(String(200), index=True)
    plant_tujuan = Column(String(200), index=True)
    provinsi_asal = Column(String(100))
    kabupaten_asal = Column(String(100))
    provinsi_tujuan = Column(String(100))
    kabupaten_tujuan = Column(String(100))
    material = Column(String(200))
    tgl_gi = Column(Date)
    is_matched = Column(Boolean, default=False, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    report = relationship("IndigoReport", backref="do_records")
