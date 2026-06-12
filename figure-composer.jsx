import { useState, useRef } from "react";

// ─────────────────────────────────────────────────────────────
// FIGURE COMPOSER v2 — now with horizon-aware perspective sizing
// Drag the horizon line to match the photo; figures auto-scale
// as you drag them deeper into the scene (heads track horizon).
// ─────────────────────────────────────────────────────────────

const POSES = {
  standing: {
    label: "Standing",
    path: "M50 8a14 14 0 1 1 0 28 14 14 0 0 1 0-28zM38 40h24l6 8 4 46-8 2-4-38h-2v50l8 78h-14l-6-70h-2l-6 70H24l8-78V58h-2l-4 38-8-2 4-46 6-8z",
    skeleton: [
      ["head", 50, 22], ["neck", 50, 40], ["hipC", 50, 108],
      ["lShoulder", 38, 46], ["rShoulder", 62, 46],
      ["lHand", 30, 96], ["rHand", 70, 96],
      ["lFoot", 40, 192], ["rFoot", 60, 192],
    ],
  },
  sitting: {
    label: "Sitting",
    path: "M50 14a13 13 0 1 1 0 26 13 13 0 0 1 0-26zM40 44h20l8 10 2 40h28l2 10h-34l-2 12 2 56h-13l-3-54h-4l-3 54H30l2-58-2-60 10-10z",
    skeleton: [
      ["head", 50, 27], ["neck", 50, 44], ["hipC", 46, 110],
      ["lShoulder", 40, 50], ["rShoulder", 60, 50],
      ["lHand", 36, 92], ["rHand", 92, 96],
      ["lFoot", 42, 174], ["rFoot", 56, 174],
    ],
  },
  running: {
    label: "Running",
    path: "M58 6a13 13 0 1 1 0 26 13 13 0 0 1 0-26zM48 36h20l10 8-4 44 16 24-10 8-18-26-6 22 18 36 22 26-12 10-26-30-12-34-22 28-12-8 24-32 2-44 10-32z",
    skeleton: [
      ["head", 58, 19], ["neck", 56, 38], ["hipC", 52, 100],
      ["lShoulder", 48, 42], ["rShoulder", 66, 42],
      ["lHand", 30, 70], ["rHand", 88, 78],
      ["lFoot", 20, 152], ["rFoot", 96, 178],
    ],
  },
  waving: {
    label: "Waving",
    path: "M50 12a13 13 0 1 1 0 26 13 13 0 0 1 0-26zM40 42h20l8 6-2-30 10-2 4 38-14 12-2 42 8 80h-14l-6-72h-2l-6 72H30l8-80V60l-12 36-9-3 11-44 12-7z",
    skeleton: [
      ["head", 50, 25], ["neck", 50, 42], ["hipC", 50, 108],
      ["lShoulder", 40, 48], ["rShoulder", 60, 48],
      ["lHand", 22, 92], ["rHand", 74, 18],
      ["lFoot", 40, 190], ["rFoot", 60, 190],
    ],
  },
};

const POSE_KEYS = Object.keys(POSES);

function ParkScene() {
  return (
    <svg viewBox="0 0 400 300" className="w-full h-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a8c8e8" />
          <stop offset="70%" stopColor="#e8d9c0" />
        </linearGradient>
        <linearGradient id="grass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#7a9a5a" />
          <stop offset="100%" stopColor="#5c7a42" />
        </linearGradient>
      </defs>
      <rect width="400" height="300" fill="url(#sky)" />
      <circle cx="330" cy="56" r="26" fill="#f5e6b8" opacity="0.9" />
      <rect y="180" width="400" height="120" fill="url(#grass)" />
      <path d="M0 196 Q200 178 400 192 L400 300 L0 300 Z" fill="#6b8a4e" opacity="0.6" />
      <path d="M150 300 Q190 240 240 300 Z" fill="#c9b896" opacity="0.85" />
      <rect x="58" y="128" width="12" height="64" rx="4" fill="#6b4f35" />
      <circle cx="64" cy="104" r="40" fill="#4e7038" />
      <circle cx="40" cy="120" r="26" fill="#5a7d42" />
      <circle cx="90" cy="118" r="24" fill="#456332" />
      <g stroke="#5c4632" strokeWidth="6" strokeLinecap="round">
        <line x1="266" y1="206" x2="346" y2="206" />
        <line x1="266" y1="190" x2="346" y2="190" />
        <line x1="272" y1="206" x2="272" y2="232" />
        <line x1="340" y1="206" x2="340" y2="232" />
      </g>
    </svg>
  );
}

export default function FigureComposer() {
  const canvasRef = useRef(null);
  const [bgImage, setBgImage] = useState(null);
  // figure: x = center x %, feetY = foot line y %, k = real-world height factor,
  // manualScale used when perspective is OFF
  const [figure, setFigure] = useState(null);
  const [perspective, setPerspective] = useState(true);
  const [horizonY, setHorizonY] = useState(61);
  const [horizonEdit, setHorizonEdit] = useState(false);
  const [dragTarget, setDragTarget] = useState(null); // 'figure' | 'horizon' | null
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [showPayload, setShowPayload] = useState(false);
  const dragOffset = useRef({ dx: 0, dy: 0 });

  // ── perspective math ──────────────────────────────────────
  // Horizon rule: for a standing person on flat ground at eye level,
  // on-screen height is proportional to (feetY − horizonY).
  // figH(%) = k × (feetY − horizonY)
  const figHeight = (f) =>
    perspective
      ? Math.max(4, f.k * Math.max(f.feetY - horizonY, 1.5))
      : f.manualScale * 70;

  const addFigure = () => {
    setGenerated(false);
    setFigure({ x: 50, feetY: 88, k: 1.45, manualScale: 0.55, pose: "standing", flip: false });
  };

  const ptToPct = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      cx: ((e.clientX - rect.left) / rect.width) * 100,
      cy: ((e.clientY - rect.top) / rect.height) * 100,
    };
  };

  const onCanvasPointerDown = (e) => {
    if (!horizonEdit) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragTarget("horizon");
    const { cy } = ptToPct(e);
    setHorizonY(Math.min(85, Math.max(12, cy)));
  };

  const onFigurePointerDown = (e) => {
    if (!figure || horizonEdit) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const { cx, cy } = ptToPct(e);
    dragOffset.current = { dx: cx - figure.x, dy: cy - figure.feetY };
    setDragTarget("figure");
    setGenerated(false);
  };

  const onPointerMove = (e) => {
    if (!dragTarget) return;
    e.preventDefault();
    const { cx, cy } = ptToPct(e);
    if (dragTarget === "horizon") {
      setHorizonY(Math.min(85, Math.max(12, cy)));
      setGenerated(false);
    } else if (dragTarget === "figure" && figure) {
      setFigure((f) => ({
        ...f,
        x: Math.min(96, Math.max(4, cx - dragOffset.current.dx)),
        feetY: Math.min(99, Math.max(perspective ? horizonY + 4 : 14, cy - dragOffset.current.dy)),
      }));
    }
  };

  const onPointerUp = () => setDragTarget(null);

  const handleUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setBgImage(reader.result);
      setGenerated(false);
      setHorizonEdit(true); // prompt user to set horizon on a fresh photo
    };
    reader.readAsDataURL(file);
  };

  const togglePerspective = () => {
    setFigure((f) => {
      if (!f) return f;
      const h = figHeight(f);
      if (!perspective) {
        // switching ON: derive k from current size so nothing jumps
        const k = h / Math.max(f.feetY - horizonY, 1.5);
        return { ...f, k: Math.min(4, Math.max(0.3, k)) };
      }
      // switching OFF: freeze current size into manualScale
      return { ...f, manualScale: h / 70 };
    });
    setPerspective((p) => !p);
    setGenerated(false);
  };

  const runGenerate = () => {
    setGenerating(true);
    setGenerated(false);
    setTimeout(() => { setGenerating(false); setGenerated(true); }, 1600);
  };

  const figH = figure ? figHeight(figure) : 0;
  const figW = figH / 2;
  const centerY = figure ? figure.feetY - figH / 2 : 0;
  const pose = figure ? POSES[figure.pose] : null;
  const depthPct = figure && perspective
    ? Math.round(((figure.feetY - horizonY) / (99 - horizonY)) * 100)
    : null;

  const payload = figure ? {
    task: "inpaint_person",
    model: "sdxl-inpaint + controlnet-openpose + controlnet-depth + instantid",
    camera: {
      horizon_y_pct: +horizonY.toFixed(1),
      perspective_sizing: perspective,
    },
    placement: {
      center_x_pct: +figure.x.toFixed(1),
      feet_y_pct: +figure.feetY.toFixed(1),
      height_pct: +figH.toFixed(1),
      flip_horizontal: figure.flip,
      depth_proximity_pct: depthPct,
    },
    pose: figure.pose,
    pose_keypoints: pose.skeleton.map(([name, x, y]) => ({ joint: name, x, y })),
    harmonize: { relight: "ic-light", shadow: true, color_match: true },
  } : null;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col" style={{ fontFamily: "ui-sans-serif, system-ui, sans-serif" }}>
      <header className="px-4 pt-4 pb-3 flex items-baseline justify-between border-b border-zinc-800">
        <div>
          <h1 className="text-base font-semibold tracking-tight">Figure Composer</h1>
          <p className="text-[11px] text-zinc-500">v2 · horizon-aware perspective sizing</p>
        </div>
        <label className="text-[11px] px-3 py-1.5 rounded-full border border-zinc-700 text-zinc-300 active:bg-zinc-800 cursor-pointer">
          Upload photo
          <input type="file" accept="image/*" onChange={handleUpload} className="hidden" />
        </label>
      </header>

      <div className="px-3 pt-3">
        <div
          ref={canvasRef}
          className="relative w-full overflow-hidden rounded-xl border border-zinc-800 select-none"
          style={{ aspectRatio: "4/3", touchAction: "none", cursor: horizonEdit ? "row-resize" : "default" }}
          onPointerDown={onCanvasPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
        >
          {bgImage
            ? <img src={bgImage} alt="scene" className="absolute inset-0 w-full h-full object-cover" draggable={false} />
            : <div className="absolute inset-0"><ParkScene /></div>}

          {/* horizon line */}
          {(horizonEdit || perspective) && (
            <div
              className="absolute left-0 right-0 pointer-events-none"
              style={{ top: `${horizonY}%` }}
            >
              <div
                className="w-full"
                style={{
                  height: horizonEdit ? 2 : 1,
                  background: horizonEdit
                    ? "#22d3ee"
                    : "repeating-linear-gradient(90deg, rgba(34,211,238,0.55) 0 8px, transparent 8px 16px)",
                  boxShadow: horizonEdit ? "0 0 8px rgba(34,211,238,0.8)" : "none",
                }}
              />
              <span
                className="absolute right-2 -top-5 text-[10px] px-1.5 py-0.5 rounded"
                style={{ background: "rgba(8,51,68,0.85)", color: "#67e8f9" }}
              >
                horizon {horizonEdit ? "· drag to set" : ""}
              </span>
            </div>
          )}

          {/* figure */}
          {figure && (
            <div
              className="absolute"
              style={{
                left: `${figure.x}%`,
                top: `${centerY}%`,
                width: `${figW}%`,
                height: `${figH}%`,
                transform: "translate(-50%, -50%)",
                cursor: dragTarget === "figure" ? "grabbing" : "grab",
                opacity: horizonEdit ? 0.4 : 1,
              }}
              onPointerDown={onFigurePointerDown}
            >
              {generated && (
                <div
                  className="absolute left-1/2 rounded-full"
                  style={{
                    bottom: "-2%", width: "90%", height: "7%",
                    transform: "translateX(-50%)",
                    background: "radial-gradient(ellipse, rgba(0,0,0,0.45) 0%, transparent 70%)",
                  }}
                />
              )}
              <svg
                viewBox="0 0 100 200"
                className="w-full h-full"
                style={{
                  transform: figure.flip ? "scaleX(-1)" : "none",
                  filter: generated
                    ? "drop-shadow(0 2px 3px rgba(0,0,0,0.35)) saturate(0.9) brightness(1.02)"
                    : "none",
                  transition: "filter 0.6s",
                }}
              >
                <path
                  d={pose.path}
                  fill={generated ? "#3d3a45" : "#e4a437"}
                  opacity={generated ? 0.96 : 0.92}
                  style={{ transition: "fill 0.6s" }}
                />
                {showSkeleton && pose.skeleton.map(([name, x, y]) => (
                  <circle key={name} cx={x} cy={y} r="4" fill="#22d3ee" stroke="#0e7490" strokeWidth="1" />
                ))}
              </svg>
              {!generated && (
                <div className="absolute inset-0 border border-dashed rounded pointer-events-none"
                  style={{ borderColor: "rgba(228,164,55,0.8)" }} />
              )}
            </div>
          )}

          {!figure && !horizonEdit && (
            <div className="absolute inset-0 flex items-center justify-center">
              <button
                onClick={addFigure}
                className="px-4 py-2.5 rounded-full bg-amber-500 text-zinc-950 text-sm font-semibold active:scale-95 transition-transform shadow-lg"
              >
                + Add a figure
              </button>
            </div>
          )}

          {generating && (
            <div className="absolute inset-0 bg-zinc-950/60 flex flex-col items-center justify-center gap-2">
              <div className="w-7 h-7 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
              <p className="text-xs text-amber-200">Inpainting · pose + depth ControlNet · harmonizing…</p>
            </div>
          )}
        </div>

        <p className="text-[11px] text-zinc-500 mt-1.5 px-1">
          {horizonEdit
            ? "Drag up/down on the photo to place the cyan horizon line at the scene's eye level, then tap Done."
            : figure
              ? perspective
                ? generated
                  ? "Simulated result — backend would render a photoreal person here."
                  : `Auto-size on: drag deeper → smaller. Depth ${depthPct}% (100% = nearest).`
                : "Auto-size off — size is manual."
              : "Tip: set the horizon first, then add a figure."}
        </p>
      </div>

      {/* controls */}
      <div className="px-4 pt-3 pb-4 space-y-4">
        {/* horizon + perspective row */}
        <div className="flex gap-2">
          <button
            onClick={() => setHorizonEdit((h) => !h)}
            className={`flex-1 py-2 rounded-lg border text-xs font-medium ${
              horizonEdit
                ? "border-cyan-500 bg-cyan-500/15 text-cyan-300"
                : "border-zinc-800 bg-zinc-900 text-zinc-300 active:bg-zinc-800"
            }`}
          >
            {horizonEdit ? "✓ Done setting horizon" : "Set horizon"}
          </button>
          <button
            onClick={togglePerspective}
            disabled={!figure}
            className={`flex-1 py-2 rounded-lg border text-xs font-medium disabled:opacity-40 ${
              perspective
                ? "border-amber-500 bg-amber-500/10 text-amber-300"
                : "border-zinc-800 bg-zinc-900 text-zinc-300 active:bg-zinc-800"
            }`}
          >
            Auto-size: {perspective ? "ON" : "OFF"}
          </button>
        </div>

        {figure && (
          <>
            <div>
              <p className="text-[11px] uppercase tracking-widest text-zinc-500 mb-1.5">Pose</p>
              <div className="flex gap-2">
                {POSE_KEYS.map((k) => (
                  <button
                    key={k}
                    onClick={() => { setFigure((f) => ({ ...f, pose: k })); setGenerated(false); }}
                    className={`flex-1 rounded-lg border px-1 pt-1.5 pb-1 flex flex-col items-center gap-0.5 transition-colors ${
                      figure.pose === k
                        ? "border-amber-500 bg-amber-500/10"
                        : "border-zinc-800 bg-zinc-900 active:bg-zinc-800"
                    }`}
                  >
                    <svg viewBox="0 0 100 200" className="h-9">
                      <path d={POSES[k].path} fill={figure.pose === k ? "#e4a437" : "#71717a"} />
                    </svg>
                    <span className={`text-[10px] ${figure.pose === k ? "text-amber-400" : "text-zinc-500"}`}>
                      {POSES[k].label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex-1">
                <p className="text-[11px] uppercase tracking-widest text-zinc-500 mb-1">
                  {perspective ? "Person height" : "Size"}
                </p>
                {perspective ? (
                  <input
                    type="range" min="0.5" max="2.6" step="0.01"
                    value={figure.k}
                    onChange={(e) => { setFigure((f) => ({ ...f, k: +e.target.value })); setGenerated(false); }}
                    className="w-full accent-amber-500"
                  />
                ) : (
                  <input
                    type="range" min="0.2" max="1.1" step="0.01"
                    value={figure.manualScale}
                    onChange={(e) => { setFigure((f) => ({ ...f, manualScale: +e.target.value })); setGenerated(false); }}
                    className="w-full accent-amber-500"
                  />
                )}
              </div>
              <button
                onClick={() => { setFigure((f) => ({ ...f, flip: !f.flip })); setGenerated(false); }}
                className="px-3 py-2 rounded-lg border border-zinc-800 bg-zinc-900 text-xs text-zinc-300 active:bg-zinc-800"
              >
                ↔ Flip
              </button>
              <button
                onClick={() => setShowSkeleton((s) => !s)}
                className={`px-3 py-2 rounded-lg border text-xs active:bg-zinc-800 ${
                  showSkeleton ? "border-cyan-600 text-cyan-300 bg-cyan-950/40" : "border-zinc-800 bg-zinc-900 text-zinc-300"
                }`}
              >
                Joints
              </button>
            </div>

            <div className="flex gap-2">
              <button
                onClick={runGenerate}
                disabled={generating || horizonEdit}
                className="flex-1 py-3 rounded-xl bg-amber-500 text-zinc-950 text-sm font-bold active:scale-[0.98] transition-transform disabled:opacity-50"
              >
                {generated ? "Regenerate" : "Generate"}
              </button>
              <button
                onClick={() => { setFigure(null); setGenerated(false); }}
                className="px-4 py-3 rounded-xl border border-zinc-800 bg-zinc-900 text-sm text-zinc-400 active:bg-zinc-800"
              >
                Clear
              </button>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 overflow-hidden">
              <button
                onClick={() => setShowPayload((s) => !s)}
                className="w-full flex items-center justify-between px-3 py-2.5"
              >
                <span className="text-[11px] uppercase tracking-widest text-zinc-400">
                  Backend payload {generated && <span className="text-emerald-400 normal-case tracking-normal">· sent ✓</span>}
                </span>
                <span className="text-zinc-500 text-xs">{showPayload ? "▲" : "▼"}</span>
              </button>
              {showPayload && payload && (
                <pre className="px-3 pb-3 text-[10px] leading-relaxed text-amber-200/90 overflow-x-auto" style={{ fontFamily: "ui-monospace, monospace" }}>
{JSON.stringify(payload, null, 2)}
                </pre>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
