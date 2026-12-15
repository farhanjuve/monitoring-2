import raw from "./cakupan-wilayah.json";

export type CakupanStatus = "no_warehouse" | "cross_region" | "local";

export interface CakupanOrigin {
  nama: string;
  ton: number;
}

export interface CakupanKabupaten {
  kode: number;
  nama: string;
  provinsi: string;
  status: CakupanStatus;
  outstanding: number;
  rows: number;
  so: number;
  distributor: number;
  end_user: number;
  origins: CakupanOrigin[];
}

export interface CakupanProvince {
  nama: string;
  outstanding: number;
  no_warehouse: number;
  no_warehouse_kabupaten: number;
  rows: number;
  kabupaten: number;
  share_no_warehouse: number;
}

export interface CakupanKpi {
  totalOutstanding: number;
  totalRows: number;
  totalSo: number;
  totalKabupaten: number;
  noWarehouseKabupaten: number;
  noWarehouseOutstanding: number;
  noWarehouseRows: number;
  crossOutstanding: number;
  crossRows: number;
  crossKabupaten: number;
  crossKabupatenWithWarehouse: number;
}

export interface CakupanData {
  snapshot: string;
  generatedAt: string;
  source: string;
  warehouseCount: number;
  warehouseKabupaten: number;
  kpi: CakupanKpi;
  provinces: CakupanProvince[];
  kabupaten: CakupanKabupaten[];
}

/** Snapshot prototipe: SO Urea 12 Mei 2026 + master gudang aplikasi. */
export const CAKUPAN_WILAYAH = raw as CakupanData;
