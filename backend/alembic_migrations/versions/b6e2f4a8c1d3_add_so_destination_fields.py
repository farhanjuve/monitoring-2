"""Tambah tujuan SO dan supply point pada sap_outstanding_do.

Revision ID: b6e2f4a8c1d3
Revises: 9f4c1a7b2d10
Create Date: 2026-12-15

Data ZSD_SODO menyimpan tujuan SO di ``Kecamatan SO`` dan gudang/supply
point di ``Kode Gudang``/``Gudang SO Deskripsi``. Sebelumnya parser hanya
menyimpan plant asal (``Plant SO``), sehingga kabupaten tujuan tidak bisa
diketahui dari database.

Kolom baru nullable agar data lama aman. Data lama dapat diisi lewat
script ``scripts/backfill_so_destination.py`` bila file snapshot masih ada.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "b6e2f4a8c1d3"
down_revision: Union[str, Sequence[str], None] = "9f4c1a7b2d10"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "sap_outstanding_do",
        sa.Column("kode_kab_tujuan", sa.Integer(), nullable=True),
    )
    op.add_column(
        "sap_outstanding_do",
        sa.Column("kecamatan_tujuan", sa.String(length=10), nullable=True),
    )
    op.add_column(
        "sap_outstanding_do",
        sa.Column("kode_supply_point", sa.String(length=20), nullable=True),
    )
    op.add_column(
        "sap_outstanding_do",
        sa.Column("nama_supply_point", sa.String(length=200), nullable=True),
    )
    op.add_column(
        "sap_outstanding_do",
        sa.Column("tanggal_so", sa.Date(), nullable=True),
    )
    op.add_column(
        "sap_outstanding_do",
        sa.Column("qty_so", sa.Float(), nullable=True),
    )
    op.create_index(
        "ix_sap_do_tanggal_kab_tujuan",
        "sap_outstanding_do",
        ["tanggal", "kode_kab_tujuan"],
    )
    op.create_index(
        "ix_sap_do_kab_tujuan",
        "sap_outstanding_do",
        ["kode_kab_tujuan"],
    )


def downgrade() -> None:
    op.drop_index("ix_sap_do_kab_tujuan", table_name="sap_outstanding_do")
    op.drop_index("ix_sap_do_tanggal_kab_tujuan", table_name="sap_outstanding_do")
    op.drop_column("sap_outstanding_do", "qty_so")
    op.drop_column("sap_outstanding_do", "tanggal_so")
    op.drop_column("sap_outstanding_do", "nama_supply_point")
    op.drop_column("sap_outstanding_do", "kode_supply_point")
    op.drop_column("sap_outstanding_do", "kecamatan_tujuan")
    op.drop_column("sap_outstanding_do", "kode_kab_tujuan")
