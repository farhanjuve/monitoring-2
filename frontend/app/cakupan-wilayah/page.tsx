"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  MapPin,
  Route,
  Search,
  Warehouse,
} from "lucide-react";
import { CakupanMap } from "@/components/cakupan/CakupanMap";
import {
  CAKUPAN_WILAYAH,
  type CakupanStatus,
} from "@/lib/cakupan-wilayah";
import { kabupatenKey, type GeoCollection } from "@/lib/kabupaten";

type TabKey = CakupanStatus | "all";

const data = CAKUPAN_WILAYAH;
const kpi = data.kpi;

const TAB_LABEL: Record<TabKey, string> = {
  no_warehouse: "Tanpa gudang",
  cross_region: "Lintas wilayah",
  local: "Lokal",
  all: "Semua",
};

const STATUS_META: Record<
  CakupanStatus,
  { label: string; badge: string; dot: string }
> = {
  no_warehouse: {
    label: "Tanpa gudang",
    badge: "border-red-200 bg-red-50 text-red-700",
    dot: "bg-red-500",
  },
  cross_region: {
    label: "Lintas wilayah",
    badge: "border-amber-200 bg-amber-50 text-amber-700",
    dot: "bg-amber-500",
  },
  local: {
    label: "Lokal",
    badge: "border-emerald-200 bg-emerald-50 text-emerald-700",
    dot: "bg-emerald-500",
  },
};

const fmt = (value: number) =>
  value.toLocaleString("id-ID", { maximumFractionDigits: 1 });

const pct = (part: number, total: number) =>
  total > 0
    ? `${((part / total) * 100).toLocaleString("id-ID", {
        maximumFractionDigits: 1,
      })}%`
    : "—";

const fmtPct = (value: number) =>
  `${value.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`;

export default function CakupanWilayahPage() {
  const [geo, setGeo] = useState<GeoCollection | null>(null);
  const [tab, setTab] = useState<TabKey>("no_warehouse");
  const [province, setProvince] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/indonesia-kabupaten.geojson")
      .then((response) => response.json())
      .then((collection: GeoCollection) => {
        if (alive) setGeo(collection);
      })
      .catch((error) => console.error(error));
    return () => {
      alive = false;
    };
  }, []);

  const provinces = useMemo(
    () =>
      Array.from(
        new Set(data.kabupaten.map((item) => item.provinsi)),
      ).sort((a, b) => a.localeCompare(b, "id")),
    [],
  );

  const counts = useMemo<Record<TabKey, number>>(
    () => ({
      no_warehouse: data.kabupaten.filter(
        (item) => item.status === "no_warehouse",
      ).length,
      cross_region: data.kabupaten.filter(
        (item) => item.status === "cross_region",
      ).length,
      local: data.kabupaten.filter((item) => item.status === "local").length,
      all: data.kabupaten.length,
    }),
    [],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return data.kabupaten.filter((item) => {
      if (tab !== "all" && item.status !== tab) return false;
      if (province !== "all" && item.provinsi !== province) return false;
      if (
        needle &&
        !`${item.nama} ${item.provinsi}`.toLowerCase().includes(needle)
      ) {
        return false;
      }
      return true;
    });
  }, [tab, province, query]);

  const selected = useMemo(
    () =>
      data.kabupaten.find(
        (item) => kabupatenKey(item.nama) === selectedKey,
      ) ?? null,
    [selectedKey],
  );

  const cards = [
    {
      label: "Kabupaten tanpa gudang",
      value: `${kpi.noWarehouseKabupaten}`,
      hint: `dari ${kpi.totalKabupaten} kabupaten tujuan SO`,
      icon: AlertTriangle,
      tone: "bg-red-50 text-red-600",
    },
    {
      label: "Outstanding tanpa gudang",
      value: `${fmt(kpi.noWarehouseOutstanding)} t`,
      hint: `${pct(kpi.noWarehouseOutstanding, kpi.totalOutstanding)} dari total outstanding`,
      icon: MapPin,
      tone: "bg-amber-50 text-amber-600",
    },
    {
      label: "Outstanding lintas kabupaten",
      value: `${fmt(kpi.crossOutstanding)} t`,
      hint: `${pct(kpi.crossOutstanding, kpi.totalOutstanding)} · termasuk wilayah tanpa gudang`,
      icon: Route,
      tone: "bg-blue-50 text-pupuk-darkBlue",
    },
    {
      label: "Gudang di master",
      value: `${data.warehouseCount}`,
      hint: `di ${data.warehouseKabupaten} kabupaten/kota`,
      icon: Warehouse,
      tone: "bg-emerald-50 text-emerald-700",
    },
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700">
              Prototipe
            </span>
            <span className="text-xs text-slate-400">
              Snapshot SO 12 Mei 2026
            </span>
          </div>
          <h1 className="mt-2 text-3xl font-bold text-pupuk-darkBlue">
            Cakupan Wilayah
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            Wilayah yang punya permintaan SO tetapi belum punya gudang di
            master, beserta gudang asal yang menyuplainya.
          </p>
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  {card.label}
                </p>
                <p className="mt-2 text-2xl font-bold text-pupuk-darkBlue">
                  {card.value}
                </p>
              </div>
              <span className={`rounded-lg p-2 ${card.tone}`}>
                <card.icon className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-400">{card.hint}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-pupuk-darkBlue">
                Peta cakupan
              </h2>
              <p className="text-xs text-slate-400">
                Klik kabupaten untuk melihat asal pasokan.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] text-slate-500">
              {(
                [
                  ["no_warehouse", "Tanpa gudang"],
                  ["cross_region", "Lintas wilayah"],
                  ["local", "Lokal"],
                  ["none", "Tanpa permintaan"],
                ] as const
              ).map(([status, label]) => (
                <span key={status} className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2.5 w-2.5 rounded-sm ${
                      status === "no_warehouse"
                        ? "bg-red-500"
                        : status === "cross_region"
                          ? "bg-amber-500"
                          : status === "local"
                            ? "bg-emerald-500"
                            : "bg-slate-200"
                    }`}
                  />
                  {label}
                </span>
              ))}
            </div>
          </div>

          <CakupanMap
            geo={geo}
            items={data.kabupaten}
            selectedKey={selectedKey}
            onSelect={setSelectedKey}
          />

          {selected && (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-800">
                    {selected.nama}
                  </p>
                  <p className="text-xs text-slate-500">
                    {selected.provinsi} · {selected.so} SO ·{" "}
                    {selected.distributor} distributor · {selected.end_user} end
                    user
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold text-pupuk-darkBlue">
                    {fmt(selected.outstanding)} t
                  </p>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                      STATUS_META[selected.status].badge
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        STATUS_META[selected.status].dot
                      }`}
                    />
                    {STATUS_META[selected.status].label}
                  </span>
                </div>
              </div>
              <div className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-xs text-slate-600">
                {selected.origins.map((origin) => (
                  <div
                    key={origin.nama}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="truncate">{origin.nama}</span>
                    <span className="shrink-0 font-medium">
                      {fmt(origin.ton)} t
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="flex min-h-0 flex-col rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-pupuk-darkBlue">
                Daftar wilayah
              </h2>
              <span className="text-xs text-slate-400">
                {filtered.length} kabupaten
              </span>
            </div>

            <div className="mt-3 flex flex-wrap gap-2" role="tablist">
              {(Object.keys(TAB_LABEL) as TabKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    tab === key
                      ? "border-pupuk-darkBlue bg-pupuk-darkBlue text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}
                >
                  {TAB_LABEL[key]}{" "}
                  <span className="opacity-70">({counts[key]})</span>
                </button>
              ))}
            </div>

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <label className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Cari kabupaten…"
                  className="h-9 w-full rounded-md border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-700 outline-none focus:border-pupuk-darkBlue focus:ring-2 focus:ring-pupuk-darkBlue/15"
                />
              </label>
              <select
                value={province}
                onChange={(event) => setProvince(event.target.value)}
                className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-pupuk-darkBlue focus:ring-2 focus:ring-pupuk-darkBlue/15"
              >
                <option value="all">Semua provinsi</option>
                {provinces.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="max-h-[560px] flex-1 overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">Kabupaten</th>
                  <th className="px-3 py-2 text-right font-semibold">
                    Outstanding
                  </th>
                  <th className="hidden px-3 py-2 text-right font-semibold sm:table-cell">
                    SO
                  </th>
                  <th className="px-3 py-2 font-semibold">Asal utama</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => {
                  const key = kabupatenKey(item.nama);
                  const active = key === selectedKey;
                  const meta = STATUS_META[item.status];
                  return (
                    <tr
                      key={item.kode}
                      tabIndex={0}
                      onClick={() => setSelectedKey(active ? null : key)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedKey(active ? null : key);
                        }
                      }}
                      aria-selected={active}
                      className={`cursor-pointer align-top transition-colors focus:outline-none focus-visible:bg-slate-100 ${
                        active ? "bg-slate-50" : "hover:bg-slate-50/70"
                      }`}
                    >
                      <td className="px-3 py-2">
                        <p className="font-medium text-slate-800">
                          {item.nama}
                        </p>
                        <p className="text-xs text-slate-400">
                          {item.provinsi}
                        </p>
                        <span
                          className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.badge}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${meta.dot}`}
                          />
                          {meta.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-pupuk-darkBlue">
                        {fmt(item.outstanding)} t
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-2 text-right text-xs text-slate-500 sm:table-cell">
                        {item.so}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-500">
                        {item.origins.slice(0, 2).map((origin) => (
                          <div
                            key={origin.nama}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="max-w-[13rem] truncate">
                              {origin.nama}
                            </span>
                            <span className="shrink-0 text-slate-400">
                              {fmt(origin.ton)} t
                            </span>
                          </div>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtered.length === 0 && (
              <p className="px-4 py-10 text-center text-sm text-slate-400">
                Tidak ada wilayah yang cocok dengan filter.
              </p>
            )}
          </div>
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-pupuk-darkBlue">
              Ringkasan per provinsi
            </h2>
            <p className="text-xs text-slate-400">
              Diurutkan berdasarkan total outstanding SO.
            </p>
          </div>
          <span className="text-xs text-slate-400">
            {data.provinces.length} provinsi
          </span>
        </div>
        <div className="mt-3 max-h-80 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2 font-semibold">Provinsi</th>
                <th className="px-3 py-2 text-right font-semibold">
                  Outstanding
                </th>
                <th className="px-3 py-2 text-right font-semibold">
                  Tanpa gudang
                </th>
                <th className="px-3 py-2 font-semibold">Porsi tanpa gudang</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.provinces.map((item) => (
                <tr key={item.nama}>
                  <td className="px-3 py-2 font-medium text-slate-700">
                    {item.nama}
                    <span className="ml-1 text-xs font-normal text-slate-400">
                      ({item.no_warehouse_kabupaten} kab.)
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right text-slate-600">
                    {fmt(item.outstanding)} t
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-medium text-red-600">
                    {fmt(item.no_warehouse)} t
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-red-500"
                          style={{
                            width: `${Math.min(100, item.share_no_warehouse)}%`,
                          }}
                        />
                      </div>
                      <span className="w-12 text-right text-xs text-slate-500">
                        {fmtPct(item.share_no_warehouse)}
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className="text-[11px] leading-relaxed text-slate-400">
        Sumber: {data.source}. Tujuan SO diambil dari kode kecamatan (4 digit
        pertama); asal dari <code>Plant SO</code> ke master gudang. “Tanpa
        gudang” berarti tidak ada gudang di master aplikasi (
        {data.warehouseCount} gudang / {data.warehouseKabupaten} kabupaten),
        bukan bukti fisik lapangan. Halaman ini masih statis dan belum
        terhubung ke upload SO.
      </p>
    </div>
  );
}
