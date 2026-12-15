"use client";

import { useMemo } from "react";
import {
  ComposableMap,
  Geographies,
  Geography,
} from "react-simple-maps";
import { Tooltip } from "react-tooltip";
import "react-tooltip/dist/react-tooltip.css";
import {
  featureKey,
  kabupatenKey,
  type GeoCollection,
} from "@/lib/kabupaten";
import type { CakupanKabupaten, CakupanStatus } from "@/lib/cakupan-wilayah";

interface CakupanMapProps {
  geo: GeoCollection | null;
  items: CakupanKabupaten[];
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
}

const STATUS_FILL: Record<CakupanStatus | "none", string> = {
  no_warehouse: "#dc2626",
  cross_region: "#f59e0b",
  local: "#10b981",
  none: "#e2e8f0",
};

const STATUS_LABEL: Record<CakupanStatus | "none", string> = {
  no_warehouse: "Tanpa gudang",
  cross_region: "Lintas wilayah",
  local: "Lokal",
  none: "Tidak ada permintaan",
};

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const fmt = (value: number) =>
  value.toLocaleString("id-ID", { maximumFractionDigits: 1 });

export function CakupanMap({
  geo,
  items,
  selectedKey,
  onSelect,
}: CakupanMapProps) {
  const byKey = useMemo(() => {
    const map = new Map<string, CakupanKabupaten>();
    for (const item of items) map.set(kabupatenKey(item.nama), item);
    return map;
  }, [items]);

  const tooltips = useMemo(() => {
    const map = new Map<string, string>();
    byKey.forEach((item, key) => {
      const origins = item.origins
        .slice(0, 2)
        .map(
          (origin) =>
            `<span class="row"><span>${escapeHtml(origin.nama)}</span><b>${fmt(origin.ton)} t</b></span>`,
        )
        .join("");
      map.set(
        key,
        `<b>${escapeHtml(item.nama)}</b><span class="sub">${escapeHtml(item.provinsi)}</span>` +
          `<span class="row"><span>Outstanding</span><b>${fmt(item.outstanding)} ton</b></span>` +
          `<span class="row"><span>Status</span><b>${STATUS_LABEL[item.status]}</b></span>` +
          origins,
      );
    });
    return map;
  }, [byKey]);

  return (
    <div className="relative h-[420px] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
      <Tooltip id="cakupan-tooltip" className="cakupan-tooltip" />
      {geo && (
        <ComposableMap
          width={900}
          height={480}
          projection="geoMercator"
          projectionConfig={{ center: [118, -2.4], scale: 1000 }}
          className="h-full w-full"
          aria-label="Peta cakupan wilayah berdasarkan tujuan SO"
        >
          <Geographies geography={geo as never}>
            {({ geographies }) =>
              geographies.map((feature) => {
                const key = featureKey(feature);
                const item = byKey.get(key);
                const status = item?.status ?? "none";
                const selected = key === selectedKey;
                const name = feature.properties.WADMKK ?? "Kabupaten";
                const tooltip =
                  tooltips.get(key) ??
                  `<b>${escapeHtml(name)}</b><span class="sub">Tidak ada permintaan SO</span>`;

                return (
                  <Geography
                    key={feature.rsmKey}
                    geography={feature}
                    tabIndex={-1}
                    role="img"
                    aria-label={`${name} — ${STATUS_LABEL[status]}${
                      item ? `, ${fmt(item.outstanding)} ton` : ""
                    }`}
                    onClick={() => onSelect(selected ? null : key)}
                    style={{
                      default: {
                        fill: STATUS_FILL[status],
                        outline: "none",
                        stroke: selected ? "#0f172a" : "#ffffff",
                        strokeWidth: selected ? 1.6 : 0.35,
                        cursor: item ? "pointer" : "default",
                      },
                      hover: {
                        fill: STATUS_FILL[status],
                        outline: "none",
                        stroke: "#334155",
                        strokeWidth: selected ? 1.6 : 1,
                        cursor: item ? "pointer" : "default",
                      },
                      pressed: {
                        fill: STATUS_FILL[status],
                        outline: "none",
                      },
                    }}
                    data-tooltip-id="cakupan-tooltip"
                    data-tooltip-html={tooltip}
                  />
                );
              })
            }
          </Geographies>
        </ComposableMap>
      )}
    </div>
  );
}
