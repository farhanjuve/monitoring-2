import raw from "./wilayah-kemendagri.json";

export interface WilayahRef {
  kode: number;
  nama: string;
  provinsi: string;
}

/** Referensi kode kabupaten/kota Kemendagri (514 wilayah). */
export const WILAYAH_KEMENDAGRI = raw as WilayahRef[];

export const WILAYAH_BY_KODE = new Map(
  WILAYAH_KEMENDAGRI.map((item) => [item.kode, item]),
);
