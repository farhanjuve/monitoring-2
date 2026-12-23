"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ComposableMap,
  Geographies,
  Geography,
  Marker,
  ZoomableGroup,
} from "react-simple-maps";
import {
  Crosshair,
  Download,
  Eraser,
  ImageDown,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Upload,
} from "lucide-react";
import {
  type BBox,
  centerOfBBox,
  displayKabupaten,
  featureBBox,
  titleCaseName,
  unionBBox,
} from "@/lib/kabupaten";
import { getRegionalLabel } from "@/lib/regions";

type Mode = "kota" | "provinsi" | "regional";

interface FeatureProps {
  WADMPR?: string;
  WADMKK?: string;
  [key: string]: unknown;
}

interface MapFeature {
  type: "Feature";
  properties: FeatureProps;
  geometry: { type: string; coordinates: unknown };
}

interface MapCollection {
  type: "FeatureCollection";
  features: MapFeature[];
}

const PALETTE = [
  "#0b4b36",
  "#007a3f",
  "#00a859",
  "#eab308",
  "#f97316",
  "#ef4444",
  "#007bff",
  "#2563eb",
  "#7c3aed",
  "#db2777",
  "#64748b",
  "#0f172a",
];

const NO_COLOR = "#e2e8f0";

const STORAGE_KEY = "pupuk-monitor-peta-manual-v1";
const LABEL_STORAGE_KEY = "pupuk-monitor-peta-label-v1";
const LEGEND_STORAGE_KEY = "pupuk-monitor-peta-legend-v1";

interface LegendState {
  labels: Record<string, string>;
  title: string;
  pos: { xPct: number; yPct: number } | null;
  includeInExport: boolean;
}

const LEGEND_DEFAULT: LegendState = {
  labels: {},
  title: "Keterangan",
  pos: null,
  includeInExport: true,
};

interface LegendEntry {
  color: string;
  label: string;
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/** Menggambar kartu legenda di kanvas ekspor (satuan koordinat viewBox peta). */
function drawLegendOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  title: string,
  entries: LegendEntry[],
  pos: { xPct: number; yPct: number } | null
) {
  if (entries.length === 0) return;
  const padding = 10;
  const titleFont = '600 8.5px system-ui, -apple-system, "Segoe UI", sans-serif';
  const rowFont = '500 9px system-ui, -apple-system, "Segoe UI", sans-serif';
  const titleHeight = 11;
  const rowHeight = 14;
  const swatch = 7;
  const gap = 6;
  const titleText = (title.trim() || "Keterangan").toUpperCase();

  ctx.save();
  ctx.font = titleFont;
  const titleWidth = ctx.measureText(titleText).width;
  ctx.font = rowFont;
  const labelWidths = entries.map((entry) => ctx.measureText(entry.label).width);
  const contentWidth = Math.max(
    titleWidth,
    swatch + gap + Math.max(0, ...labelWidths)
  );
  const legendWidth = padding * 2 + contentWidth;
  const legendHeight = padding * 2 + titleHeight + 4 + entries.length * rowHeight;
  const margin = 12;

  let x = margin;
  let y = height - legendHeight - margin;
  if (pos) {
    x = Math.min(Math.max(pos.xPct * width, 0), Math.max(0, width - legendWidth));
    y = Math.min(Math.max(pos.yPct * height, 0), Math.max(0, height - legendHeight));
  }

  roundedRectPath(ctx, x, y, legendWidth, legendHeight, 5);
  ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
  ctx.fill();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = titleFont;
  ctx.fillStyle = "#64748b";
  ctx.fillText(titleText, x + padding, y + padding + titleHeight / 2);

  ctx.font = rowFont;
  const rowTop = y + padding + titleHeight + 4;
  entries.forEach((entry, index) => {
    const centerY = rowTop + index * rowHeight + rowHeight / 2;
    roundedRectPath(ctx, x + padding, centerY - swatch / 2, swatch, swatch, 1.5);
    ctx.fillStyle = entry.color;
    ctx.fill();
    ctx.strokeStyle = "rgba(15, 23, 42, 0.15)";
    ctx.lineWidth = 0.5;
    ctx.stroke();
    ctx.fillStyle = "#334155";
    ctx.fillText(entry.label, x + padding + swatch + gap, centerY);
  });
  ctx.restore();
}

/** Ukuran font label dalam satuan SVG (ikut menyesuaikan lebar kanvas). */
const LABEL_SIZES = [
  { value: 3, label: "Sangat kecil" },
  { value: 4.5, label: "Kecil" },
  { value: 6, label: "Sedang" },
  { value: 8, label: "Besar" },
  { value: 11, label: "Sangat besar" },
] as const;

const UKURAN_LABEL_DEFAULT = 4.5;

/** Titik awal peta dan batas zoom. */
const MAP_CENTER: [number, number] = [118, -2];
const ZOOM_MIN = 1;
const ZOOM_MAX = 12;
const ZOOM_STEP = 1.6;

interface TitikLabel {
  key: string;
  coordinates: [number, number];
  teks: string;
}

/** "KAB. BANDUNG" / "KOTA BANDUNG" → "Bandung" agar ringkas di peta. */
const namaKota = (kab: string) =>
  titleCaseName(
    kab
      .replace(/^(KAB\.|KABUPATEN)\s*(ADM\.\s*|ADMINISTRASI\s*)?/i, "")
      .replace(/^KOTA\s+(ADM\.\s*|ADMINISTRASI\s*)?/i, "")
  );

const MODE_LABEL: Record<Mode, string> = {
  kota: "Per Kota",
  provinsi: "Per Provinsi",
  regional: "Per Regional",
};

const unitKey = (mode: Mode, prov: string, kab: string) => {
  if (mode === "kota") return `kota|${prov}|${kab}`;
  if (mode === "provinsi") return `provinsi|${prov}`;
  return `regional|${getRegionalLabel(prov)}`;
};

/** Properti yang perlu disalin ke SVG kloning agar hasil raster sama dengan layar. */
const EXPORT_SVG_PROPS = [
  "fill",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-opacity",
  "fill-opacity",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "text-anchor",
  "dominant-baseline",
  "paint-order",
  "letter-spacing",
] as const;

export function ColorMapEditor() {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const mapWrapRef = useRef<HTMLDivElement | null>(null);
  const legendRef = useRef<HTMLDivElement | null>(null);
  const legendDragRef = useRef<{
    offsetX: number;
    offsetY: number;
    width: number;
    height: number;
  } | null>(null);
  const [legend, setLegend] = useState<LegendState>(LEGEND_DEFAULT);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [exporting, setExporting] = useState<"png" | "jpeg" | null>(null);
  const [geo, setGeo] = useState<MapCollection | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("kota");
  const [activeColor, setActiveColor] = useState<string>(PALETTE[0]);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [hovered, setHovered] = useState<{ nama: string; warna: string | null } | null>(null);
  const [selectedUnit, setSelectedUnit] = useState<string>("");
  const [showLabels, setShowLabels] = useState(false);
  const [labelSize, setLabelSize] = useState<number>(UKURAN_LABEL_DEFAULT);
  const [posisi, setPosisi] = useState<{ coordinates: [number, number]; zoom: number }>({
    coordinates: MAP_CENTER,
    zoom: 1,
  });

  useEffect(() => {
    let active = true;
    fetch("/indonesia-kabupaten.geojson")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (active) setGeo(data);
      })
      .catch((err) => {
        if (active) setLoadError(`Gagal memuat peta: ${err.message}`);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) setAssignments(JSON.parse(raw));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(LABEL_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { show?: boolean; size?: number };
      if (typeof parsed.show === "boolean") setShowLabels(parsed.show);
      if (typeof parsed.size === "number" && parsed.size > 0) setLabelSize(parsed.size);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(LEGEND_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<LegendState>;
      setLegend((prev) => ({
        ...prev,
        labels:
          parsed.labels && typeof parsed.labels === "object"
            ? parsed.labels
            : prev.labels,
        title: typeof parsed.title === "string" ? parsed.title : prev.title,
        pos:
          parsed.pos &&
          Number.isFinite(parsed.pos.xPct) &&
          Number.isFinite(parsed.pos.yPct)
            ? parsed.pos
            : prev.pos,
        includeInExport:
          typeof parsed.includeInExport === "boolean"
            ? parsed.includeInExport
            : prev.includeInExport,
      }));
    } catch {
      /* ignore */
    }
  }, []);

  const persist = useCallback((next: Record<string, string>) => {
    setAssignments(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const updateLegend = useCallback(
    (updater: (prev: LegendState) => LegendState, persistNow = true) => {
      setLegend((prev) => {
        const next = updater(prev);
        if (persistNow) {
          try {
            window.localStorage.setItem(LEGEND_STORAGE_KEY, JSON.stringify(next));
          } catch {
            /* ignore */
          }
        }
        return next;
      });
    },
    []
  );

  const provinces = useMemo(() => {
    if (!geo) return [] as string[];
    return Array.from(new Set(geo.features.map((f) => f.properties.WADMPR ?? "")))
      .filter(Boolean)
      .sort();
  }, [geo]);

  const cities = useMemo(() => {
    if (!geo) return [] as string[];
    return geo.features
      .map((f) => `${f.properties.WADMPR ?? ""}|${f.properties.WADMKK ?? ""}`)
      .filter((v) => v.includes("|"))
      .sort();
  }, [geo]);

  const regionals = useMemo(() => {
    if (!geo) return [] as string[];
    return Array.from(
      new Set(geo.features.map((f) => getRegionalLabel(f.properties.WADMPR ?? "")))
    ).sort();
  }, [geo]);

  /**
   * Nama pendek kota/kabupaten bisa kembar (mis. Mojokerto, Malang, Kediri).
   * Hanya saat kembar, label diberi prefiks "Kota" / "Kab." agar bisa dibedakan.
   */
  const namaPendekWilayah = useMemo(() => {
    const map = new Map<string, string>();
    if (!geo) return map;
    const counts = new Map<string, number>();
    geo.features.forEach((f) => {
      const nama = namaKota(String(f.properties.WADMKK ?? ""));
      if (nama) counts.set(nama, (counts.get(nama) ?? 0) + 1);
    });
    geo.features.forEach((f) => {
      const raw = String(f.properties.WADMKK ?? "").trim();
      if (!raw) return;
      const pendek = namaKota(raw);
      map.set(raw, (counts.get(pendek) ?? 0) > 1 ? displayKabupaten(raw) : pendek);
    });
    return map;
  }, [geo]);

  const unitOptions = useMemo(() => {
    if (mode === "kota") {
      return cities.map((c) => {
        const [prov, kab] = c.split("|");
        return {
          value: unitKey(mode, prov, kab),
          label: `${displayKabupaten(kab)} — ${prov}`,
        };
      });
    }
    if (mode === "provinsi") {
      return provinces.map((p) => ({ value: unitKey(mode, p, p), label: p }));
    }
    return regionals.map((r) => ({ value: `regional|${r}`, label: r }));
  }, [mode, cities, provinces, regionals]);

  const ubahLabel = useCallback(
    (next: { show?: boolean; size?: number }) => {
      const show = next.show ?? showLabels;
      const size = next.size ?? labelSize;
      setShowLabels(show);
      setLabelSize(size);
      try {
        window.localStorage.setItem(
          LABEL_STORAGE_KEY,
          JSON.stringify({ show, size })
        );
      } catch {
        /* ignore */
      }
    },
    [showLabels, labelSize]
  );

  const perbesar = useCallback(() => {
    setPosisi((prev) => ({
      ...prev,
      zoom: Math.min(ZOOM_MAX, prev.zoom * ZOOM_STEP),
    }));
  }, []);

  const perkecil = useCallback(() => {
    setPosisi((prev) => ({
      ...prev,
      zoom: Math.max(ZOOM_MIN, prev.zoom / ZOOM_STEP),
    }));
  }, []);

  const resetPeta = useCallback(() => {
    setPosisi({ coordinates: MAP_CENTER, zoom: 1 });
  }, []);

  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === editorRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = editorRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch (err) {
      console.error(err);
    }
  }, []);

  const handleLegendPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const wrap = mapWrapRef.current;
    const el = legendRef.current;
    if (!wrap || !el) return;
    const wrapRect = wrap.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    if (elRect.width > wrapRect.width || elRect.height > wrapRect.height) return;
    e.preventDefault();
    legendDragRef.current = {
      offsetX: e.clientX - elRect.left,
      offsetY: e.clientY - elRect.top,
      width: elRect.width,
      height: elRect.height,
    };
    el.setPointerCapture(e.pointerId);
  };

  const handleLegendPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = legendDragRef.current;
    const wrap = mapWrapRef.current;
    if (!drag || !wrap) return;
    const wrapRect = wrap.getBoundingClientRect();
    if (!wrapRect.width || !wrapRect.height) return;
    const left = Math.min(
      Math.max(0, e.clientX - wrapRect.left - drag.offsetX),
      Math.max(0, wrapRect.width - drag.width)
    );
    const top = Math.min(
      Math.max(0, e.clientY - wrapRect.top - drag.offsetY),
      Math.max(0, wrapRect.height - drag.height)
    );
    updateLegend(
      (prev) => ({
        ...prev,
        pos: { xPct: left / wrapRect.width, yPct: top / wrapRect.height },
      }),
      false
    );
  };

  const handleLegendPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!legendDragRef.current) return;
    legendDragRef.current = null;
    const el = legendRef.current;
    if (el?.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    updateLegend((prev) => ({ ...prev }), true);
  };

  /**
   * Font label dibagi skala zoom supaya ukuran di layar tetap sama saat
   * diperbesar — kalau tidak, label ikut membesar dan menutupi peta.
   */
  const ukuranLabel = Math.max(0.2, labelSize / posisi.zoom);

  /**
   * Titik dan teks label mengikuti mode:
   * - "kota"     : seluruh kabupaten/kota (507 titik)
   * - "provinsi" : satu label per provinsi, di tengah gabungan wilayahnya
   * - "regional" : satu label per regional
   * Semua wilayah diberi label; ukuran font diatur pengguna.
   */
  const labelPoints = useMemo<TitikLabel[]>(() => {
    if (!geo) return [];

    if (mode === "kota") {
      return geo.features.flatMap((feature, index) => {
        const box = featureBBox(feature);
        const nama = String(feature.properties.WADMKK ?? "").trim();
        if (!box || !nama) return [];
        return [
          {
            key: `kota-${index}-${nama}`,
            coordinates: centerOfBBox(box),
            teks: namaPendekWilayah.get(nama) ?? namaKota(nama),
          },
        ];
      });
    }

    const grup = new Map<string, Array<BBox | null>>();
    geo.features.forEach((feature) => {
      const provinsi = String(feature.properties.WADMPR ?? "").trim();
      if (!provinsi) return;
      const kunci = mode === "provinsi" ? provinsi : getRegionalLabel(provinsi);
      const daftar = grup.get(kunci) ?? [];
      daftar.push(featureBBox(feature));
      grup.set(kunci, daftar);
    });

    return Array.from(grup.entries()).flatMap(([kunci, daftar]) => {
      const gabung = unionBBox(daftar);
      if (!gabung) return [];
      return [
        {
          key: `${mode}-${kunci}`,
          coordinates: centerOfBBox(gabung),
          teks: mode === "provinsi" ? titleCaseName(kunci) : kunci,
        },
      ];
    });
  }, [geo, mode, namaPendekWilayah]);

  const applyColor = useCallback(
    (key: string, color: string | null) => {
      const next = { ...assignments };
      if (color === null || next[key] === color) {
        delete next[key];
      } else {
        next[key] = color;
      }
      persist(next);
    },
    [assignments, persist]
  );

  const handleFeatureClick = (prov: string, kab: string) => {
    applyColor(unitKey(mode, prov, kab), activeColor);
  };

  const colorOf = (prov: string, kab: string) => assignments[unitKey(mode, prov, kab)] ?? null;

  const usedColors = useMemo(() => {
    const counts = new Map<string, number>();
    Object.values(assignments).forEach((c) => counts.set(c, (counts.get(c) ?? 0) + 1));
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [assignments]);

  const handleExport = () => {
    const payload = JSON.stringify({ mode, assignments }, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `peta-manual-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportImage = async (format: "png" | "jpeg") => {
    const svg = mapWrapRef.current?.querySelector("svg");
    if (!svg || exporting) return;
    setExporting(format);
    try {
      const clone = svg.cloneNode(true) as SVGSVGElement;
      const originals = [svg, ...Array.from(svg.querySelectorAll("*"))];
      const clones = [clone, ...Array.from(clone.querySelectorAll("*"))];

      // Canvas merasterisasi SVG sebagai gambar mandiri, jadi gaya hasil
      // komputasi (termasuk var(--map-*)) harus ditulis inline ke kloning.
      originals.forEach((el, index) => {
        const target = clones[index] as SVGElement | undefined;
        if (!target) return;
        target.removeAttribute("class");
        const computed = window.getComputedStyle(el);
        EXPORT_SVG_PROPS.forEach((prop) => {
          const value = computed.getPropertyValue(prop);
          if (value) target.style.setProperty(prop, value);
        });
      });

      const viewBox = svg.getAttribute("viewBox") ?? "0 0 800 600";
      const [, , vbWidth, vbHeight] = viewBox.split(/\s+/).map(Number);
      const width = vbWidth || 800;
      const height = vbHeight || 600;
      const scale = 2;
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      clone.setAttribute("width", String(width));
      clone.setAttribute("height", String(height));
      clone.removeAttribute("style");

      const markup = new XMLSerializer().serializeToString(clone);
      const svgUrl = URL.createObjectURL(
        new Blob([markup], { type: "image/svg+xml;charset=utf-8" })
      );

      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("Gagal memuat gambar peta"));
        image.src = svgUrl;
      });
      URL.revokeObjectURL(svgUrl);

      const canvas = document.createElement("canvas");
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas tidak didukung");
      ctx.scale(scale, scale);
      // PNG dibiarkan transparan di luar daratan; JPEG tetap diberi latar
      // karena format JPEG tidak mendukung transparansi.
      if (format === "jpeg") {
        const bg =
          window
            .getComputedStyle(document.documentElement)
            .getPropertyValue("--map-bg")
            .trim() || "#f1f5f9";
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(image, 0, 0, width, height);

      if (legend.includeInExport && usedColors.length > 0) {
        drawLegendOnCanvas(
          ctx,
          width,
          height,
          legend.title,
          usedColors.map(([color]) => ({
            color,
            label: legend.labels[color]?.trim() || color,
          })),
          legend.pos
        );
      }

      const mime = format === "png" ? "image/png" : "image/jpeg";
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, mime, format === "jpeg" ? 0.95 : undefined)
      );
      if (!blob) throw new Error("Gagal membuat berkas gambar");

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `peta-manual-${new Date().toISOString().slice(0, 10)}.${
        format === "png" ? "png" : "jpg"
      }`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error(err);
    } finally {
      setExporting(null);
    }
  };

  const handleImport = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed && typeof parsed.assignments === "object" && parsed.assignments) {
          persist(parsed.assignments);
        }
      } catch {
        /* ignore file tidak valid */
      }
    };
    reader.readAsText(file);
  };

  return (
    <div
      ref={editorRef}
      className={`grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px] ${
        isFullscreen
          ? "h-screen w-screen overflow-auto bg-slate-50 p-4 xl:grid-rows-[minmax(0,1fr)]"
          : ""
      }`}
    >
      <section
        className={`min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white ${
          isFullscreen ? "flex h-[calc(100vh-2rem)] min-h-0 flex-col xl:h-auto" : ""
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">Peta:Warna Manual</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Klik wilayah pada peta untuk memberi warna. Klik lagi pada warna yang sama untuk menghapus.
              Gulir untuk zoom, geser untuk menggeser peta. Nama wilayah dan ukuran font diatur di kanan.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Tingkat pewamaan"
              className="inline-flex flex-wrap gap-1 rounded-full border border-slate-200 bg-slate-50 p-1"
            >
              {(Object.keys(MODE_LABEL) as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pupuk-darkBlue/40 ${
                    mode === m ? "bg-pupuk-darkBlue text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {MODE_LABEL[m]}
                </button>
              ))}
            </div>

            <label
              htmlFor="toggle-label-peta"
              className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600"
            >
              <input
                id="toggle-label-peta"
                type="checkbox"
                checked={showLabels}
                onChange={(e) => ubahLabel({ show: e.target.checked })}
                className="h-3.5 w-3.5 rounded border-slate-300"
              />
              Nama wilayah
            </label>

            <label className="inline-flex items-center gap-2 text-xs text-slate-600">
              <span className="text-slate-400">Font</span>
              <select
                value={labelSize}
                onChange={(e) => ubahLabel({ size: Number(e.target.value) })}
                disabled={!showLabels}
                aria-label="Ukuran font label wilayah"
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 transition-colors focus:border-pupuk-darkBlue focus:outline-none disabled:opacity-40"
              >
                {LABEL_SIZES.map((opsi) => (
                  <option key={opsi.value} value={opsi.value}>
                    {opsi.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div
          ref={mapWrapRef}
          className={`relative w-full bg-map-bg ${
            isFullscreen ? "min-h-[320px] flex-1" : "h-[420px] sm:h-[520px] md:h-[620px]"
          }`}
        >
          {geo ? (
            <>
            <ComposableMap
              width={1000}
              height={600}
              projection="geoMercator"
              projectionConfig={{ scale: 1200, center: [118, -2] }}
              className="h-full w-full outline-none"
            >
              <ZoomableGroup
                center={posisi.coordinates}
                zoom={posisi.zoom}
                minZoom={ZOOM_MIN}
                maxZoom={ZOOM_MAX}
                onMoveEnd={(pos) =>
                  setPosisi({ coordinates: pos.coordinates, zoom: pos.zoom })
                }
              >
                <Geographies geography={geo}>
                {({ geographies }) =>
                  geographies.map((g) => {
                    const prov = String(g.properties.WADMPR ?? "");
                    const kab = String(g.properties.WADMKK ?? "");
                    const color = colorOf(prov, kab);
                    const nama =
                      mode === "kota"
                        ? `${namaPendekWilayah.get(kab) ?? kab}, ${prov}`
                        : mode === "provinsi"
                          ? prov
                          : getRegionalLabel(prov);
                    return (
                      <Geography
                        key={g.rsmKey}
                        geography={g}
                        onClick={() => handleFeatureClick(prov, kab)}
                        onMouseEnter={() => setHovered({ nama, warna: color })}
                        onMouseLeave={() => setHovered(null)}
                        style={{
                          default: {
                            fill: color ?? NO_COLOR,
                            outline: "none",
                            stroke: "var(--map-stroke)",
                            strokeWidth: 0.3,
                          },
                          hover: {
                            fill: color ?? "#cbd5e1",
                            outline: "none",
                            stroke: "var(--map-ink)",
                            strokeWidth: 0.8,
                            cursor: "pointer",
                          },
                          pressed: { fill: "var(--map-ink)", outline: "none" },
                        }}
                      />
                    );
                  })
                }
              </Geographies>

              {showLabels &&
                labelPoints.map((titik) => (
                  <Marker key={titik.key} coordinates={titik.coordinates}>
                    <text
                      textAnchor="middle"
                      dominantBaseline="middle"
                      aria-hidden="true"
                      style={{
                        fontFamily: "inherit",
                        fontSize: ukuranLabel,
                        fontWeight: 600,
                        fill: "#0f172a",
                        stroke: "#ffffff",
                        strokeWidth: ukuranLabel * 0.32,
                        paintOrder: "stroke",
                        pointerEvents: "none",
                        userSelect: "none",
                      }}
                    >
                      {titik.teks}
                    </text>
                  </Marker>
                ))}
              </ZoomableGroup>
            </ComposableMap>

            <div className="absolute right-3 top-3 flex flex-col items-center gap-1 rounded-md border border-slate-200 bg-white/95 p-1 shadow-sm">
              <button
                type="button"
                onClick={perbesar}
                disabled={posisi.zoom >= ZOOM_MAX}
                aria-label="Perbesar peta"
                title="Perbesar"
                className="rounded p-1 text-slate-600 transition-colors hover:bg-slate-100 hover:text-pupuk-darkBlue disabled:opacity-30"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={perkecil}
                disabled={posisi.zoom <= ZOOM_MIN}
                aria-label="Perkecil peta"
                title="Perkecil"
                className="rounded p-1 text-slate-600 transition-colors hover:bg-slate-100 hover:text-pupuk-darkBlue disabled:opacity-30"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={resetPeta}
                aria-label="Kembalikan tampilan peta"
                title="Kembalikan tampilan"
                className="rounded p-1 text-slate-600 transition-colors hover:bg-slate-100 hover:text-pupuk-darkBlue"
              >
                <Crosshair className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="px-0.5 text-[10px] tabular-nums text-slate-400">
                {posisi.zoom.toFixed(1)}×
              </span>
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? "Keluar layar penuh" : "Layar penuh"}
                title={isFullscreen ? "Keluar layar penuh (Esc)" : "Layar penuh"}
                className="rounded p-1 text-slate-600 transition-colors hover:bg-slate-100 hover:text-pupuk-darkBlue"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>

            {usedColors.length > 0 && (
              <div
                ref={legendRef}
                onPointerDown={handleLegendPointerDown}
                onPointerMove={handleLegendPointerMove}
                onPointerUp={handleLegendPointerUp}
                onPointerCancel={handleLegendPointerUp}
                style={
                  legend.pos
                    ? {
                        left: `${legend.pos.xPct * 100}%`,
                        top: `${legend.pos.yPct * 100}%`,
                      }
                    : undefined
                }
                title="Geser untuk memindahkan legenda"
                className={`absolute z-10 cursor-move touch-none select-none rounded-md border border-slate-200 bg-white/95 px-3 py-2 shadow-sm ${
                  legend.pos ? "" : "bottom-3 left-3"
                }`}
              >
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {legend.title.trim() || "Keterangan"}
                </p>
                <ul className="space-y-1">
                  {usedColors.map(([color]) => (
                    <li key={color} className="flex items-center gap-2 text-xs text-slate-700">
                      <span
                        className="h-3 w-3 shrink-0 rounded-sm border border-black/10"
                        style={{ background: color }}
                      />
                      <span className="max-w-[200px] truncate">
                        {legend.labels[color]?.trim() || color}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            </>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-slate-400">
              {loadError ?? "Memuat peta..."}
            </div>
          )}

          {hovered && (
            <div className="pointer-events-none absolute left-3 top-3 rounded-md border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-sm">
              <p className="font-semibold text-slate-700">{hovered.nama}</p>
              {hovered.warna ? (
                <p className="mt-0.5 flex items-center gap-1.5 text-slate-500">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: hovered.warna }} />
                  {hovered.warna}
                </p>
              ) : (
                <p className="mt-0.5 text-slate-400">Belum diwarnai</p>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-3">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Palet</span>
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setActiveColor(c)}
              aria-label={`Pilih warna ${c}`}
              aria-pressed={activeColor === c}
              className={`h-6 w-6 rounded-full border-2 transition-transform ${
                activeColor === c ? "scale-110 border-slate-900" : "border-transparent"
              }`}
              style={{ background: c }}
            />
          ))}
        </div>
      </section>

      <aside className="flex flex-col gap-4 self-start xl:sticky xl:top-4">
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-800">Pilih dari daftar</h2>
            <p className="mt-0.5 text-xs text-slate-400">Tentukan warna tanpa klik peta.</p>
          </div>
          <div className="space-y-3 px-5 py-4">
            <select
              value={selectedUnit}
              onChange={(e) => setSelectedUnit(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 transition-colors focus:border-pupuk-darkBlue focus:outline-none focus:ring-2 focus:ring-pupuk-darkBlue/15"
            >
              <option value="">— Pilih wilayah —</option>
              {unitOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!selectedUnit}
                onClick={() => applyColor(selectedUnit, activeColor)}
                className="inline-flex items-center gap-1.5 rounded-md bg-pupuk-darkBlue px-3 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                Warnai
              </button>
              <button
                type="button"
                disabled={!selectedUnit}
                onClick={() => applyColor(selectedUnit, null)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-slate-400 disabled:opacity-40"
              >
                <Eraser className="h-3.5 w-3.5" />
                Hapus
              </button>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-baseline justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-800">Warna terpakai</h2>
            <span className="text-[11px] text-slate-400">{Object.keys(assignments).length} wilayah</span>
          </div>
          <div className="space-y-3 px-5 py-4">
            {usedColors.length === 0 ? (
              <p className="text-xs text-slate-400">Belum ada wilayah yang diwarnai.</p>
            ) : (
              <>
                <label className="block">
                  <span className="text-[11px] text-slate-400">Judul legenda</span>
                  <input
                    type="text"
                    value={legend.title}
                    onChange={(e) =>
                      updateLegend((prev) => ({ ...prev, title: e.target.value }))
                    }
                    placeholder="Keterangan"
                    aria-label="Judul legenda"
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 transition-colors focus:border-pupuk-darkBlue focus:outline-none focus:ring-2 focus:ring-pupuk-darkBlue/15"
                  />
                </label>
                <ul className="space-y-3">
                  {usedColors.map(([color, count]) => (
                    <li key={color} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="flex items-center gap-2 text-slate-600">
                          <span className="h-3 w-3 rounded-full" style={{ background: color }} />
                          <span className="tabular-nums">{count}</span>
                          <span className="font-mono text-[10px] text-slate-400">{color}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            persist(
                              Object.fromEntries(
                                Object.entries(assignments).filter(([, v]) => v !== color)
                              )
                            )
                          }
                          className="text-[11px] text-slate-400 underline underline-offset-2 transition-colors hover:text-slate-700"
                        >
                          hapus warna ini
                        </button>
                      </div>
                      <input
                        type="text"
                        value={legend.labels[color] ?? ""}
                        onChange={(e) =>
                          updateLegend((prev) => ({
                            ...prev,
                            labels: { ...prev.labels, [color]: e.target.value },
                          }))
                        }
                        placeholder="Keterangan warna (default: kode warna)"
                        aria-label={`Keterangan untuk warna ${color}`}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 transition-colors focus:border-pupuk-darkBlue focus:outline-none focus:ring-2 focus:ring-pupuk-darkBlue/15"
                      />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-800">Simpan &amp; ekspor</h2>
            <p className="mt-0.5 text-xs text-slate-400">Otomatis tersimpan di browser ini.</p>
          </div>
          <div className="flex flex-wrap gap-2 px-5 py-4">
            <label className="flex w-full items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={legend.includeInExport}
                onChange={(e) =>
                  updateLegend((prev) => ({ ...prev, includeInExport: e.target.checked }))
                }
                className="h-3.5 w-3.5 rounded border-slate-300"
              />
              Sertakan legenda saat ekspor gambar
            </label>
            <button
              type="button"
              onClick={() => handleExportImage("png")}
              disabled={!geo || exporting !== null}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-pupuk-darkBlue hover:text-pupuk-darkBlue disabled:opacity-40"
            >
              <ImageDown className="h-3.5 w-3.5" />
              {exporting === "png" ? "Menyiapkan..." : "Ekspor PNG"}
            </button>
            <button
              type="button"
              onClick={() => handleExportImage("jpeg")}
              disabled={!geo || exporting !== null}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-pupuk-darkBlue hover:text-pupuk-darkBlue disabled:opacity-40"
            >
              <ImageDown className="h-3.5 w-3.5" />
              {exporting === "jpeg" ? "Menyiapkan..." : "Ekspor JPEG"}
            </button>
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-pupuk-darkBlue hover:text-pupuk-darkBlue"
            >
              <Download className="h-3.5 w-3.5" />
              Ekspor JSON
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-pupuk-darkBlue hover:text-pupuk-darkBlue">
              <Upload className="h-3.5 w-3.5" />
              Impor JSON
              <input
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImport(file);
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => persist({})}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-red-500 hover:text-red-600"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset semua
            </button>
          </div>
        </section>
      </aside>
    </div>
  );
}
