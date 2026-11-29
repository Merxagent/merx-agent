"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";

// The brand object on the home page: the Agent Core mark as a real 3D octahedron. A translucent silver shell holds a
// lime-to-teal core; an orbit ring carries one agent around it. It turns slowly, follows a drag, and holds still when
// the viewer prefers reduced motion. The first frame is rendered on the server, so the page is complete without JS.

type V3 = [number, number, number];

const SIZE = 400;
const C = SIZE / 2;
const SHELL_R = 118;
const CORE_R = 44;
const ORBIT_R = 1.52; // in shell radii
const LIGHT: V3 = normalize([-0.45, 0.62, 0.65]);
const FACES: V3[] = [];
for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) FACES.push([sx, sy, sz]);

function normalize([x, y, z]: V3): V3 {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

function rotate([x, y, z]: V3, yaw: number, pitch: number): V3 {
  const x1 = x * Math.cos(yaw) + z * Math.sin(yaw);
  const z1 = -x * Math.sin(yaw) + z * Math.cos(yaw);
  return [x1, y * Math.cos(pitch) - z1 * Math.sin(pitch), y * Math.sin(pitch) + z1 * Math.cos(pitch)];
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const pt = (v: V3, r: number) => `${(C + v[0] * r).toFixed(1)},${(C - v[1] * r).toFixed(1)}`;

interface Face {
  key: string;
  points: string;
  light: number; // 0..1
  front: boolean;
  depth: number;
}

function faces(yaw: number, pitch: number, r: number): Face[] {
  return FACES.map(([sx, sy, sz]) => {
    const verts = [rotate([sx, 0, 0], yaw, pitch), rotate([0, sy, 0], yaw, pitch), rotate([0, 0, sz], yaw, pitch)];
    const n = normalize(rotate([sx, sy, sz], yaw, pitch));
    return {
      key: `${sx}${sy}${sz}`,
      points: verts.map((v) => pt(v, r)).join(" "),
      light: Math.max(0, dot(n, LIGHT)) * 0.85 + 0.15,
      front: n[2] > 0,
      depth: (verts[0][2] + verts[1][2] + verts[2][2]) / 3,
    };
  }).sort((a, b) => a.depth - b.depth);
}

// The orbit lies in a fixed tilted plane; split into the half behind the shell and the half in front of it.
const ORBIT_TILT_X = 0.34;
const ORBIT_TILT_Z = -0.42;
function orbitPoint(t: number): V3 {
  const p: V3 = [Math.cos(t) * ORBIT_R, 0, Math.sin(t) * ORBIT_R];
  const y1 = -p[2] * Math.sin(ORBIT_TILT_X);
  const z1 = p[2] * Math.cos(ORBIT_TILT_X);
  const x2 = p[0] * Math.cos(ORBIT_TILT_Z) - y1 * Math.sin(ORBIT_TILT_Z);
  const y2 = p[0] * Math.sin(ORBIT_TILT_Z) + y1 * Math.cos(ORBIT_TILT_Z);
  return [x2, y2, z1];
}
function orbitPath(front: boolean) {
  const parts: string[] = [];
  const steps = 96;
  let drawing = false;
  for (let i = 0; i <= steps; i++) {
    const v = orbitPoint((i / steps) * Math.PI * 2);
    if (v[2] >= 0 === front) {
      parts.push(`${drawing ? "L" : "M"}${pt(v, SHELL_R)}`);
      drawing = true;
    } else drawing = false;
  }
  return parts.join(" ");
}
const ORBIT_BACK = orbitPath(false);
const ORBIT_FRONT = orbitPath(true);

const REST = { yaw: 0.62, pitch: -0.42, t: 0.9 };

export function AgentCore3D({ className = "" }: { className?: string }) {
  const [pose, setPose] = useState(REST);
  const [dragging, setDragging] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);
  const spin = useRef(0.0035);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let visible = true;
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
    });
    if (svgRef.current) io.observe(svgRef.current);
    const tick = () => {
      if (visible && !drag.current && !reduce.matches && document.visibilityState === "visible") {
        setPose((p) => ({ yaw: p.yaw + spin.current, pitch: p.pitch + (REST.pitch - p.pitch) * 0.02, t: p.t + 0.006 }));
        spin.current += (0.0035 - spin.current) * 0.03;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, []);

  const onDown = (e: PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, yaw: pose.yaw, pitch: pose.pitch };
    setDragging(true);
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const next = { yaw: d.yaw + dx * 0.012, pitch: Math.max(-1.1, Math.min(0.6, d.pitch + (e.clientY - d.y) * 0.008)) };
    spin.current = Math.max(-0.05, Math.min(0.05, (next.yaw - pose.yaw) * 0.5)) || spin.current;
    setPose((p) => ({ ...p, ...next }));
  };
  const onUp = () => {
    drag.current = null;
    setDragging(false);
  };

  const shell = faces(pose.yaw, pose.pitch, SHELL_R);
  const core = faces(pose.yaw * -1.6 + 0.4, pose.pitch * 0.6, CORE_R);
  const agent = orbitPoint(pose.t);
  const agentDot = (
    <g>
      <circle cx={C + agent[0] * SHELL_R} cy={C - agent[1] * SHELL_R} r={9} fill="var(--color-signal)" opacity={0.18} />
      <circle cx={C + agent[0] * SHELL_R} cy={C - agent[1] * SHELL_R} r={4.2} fill="var(--color-signal)" />
    </g>
  );

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className={`touch-none select-none ${dragging ? "cursor-grabbing" : "cursor-grab"} ${className}`}
      role="img"
      aria-label="The Merx Agent mark: a crystal octahedron with a glowing core and one orbiting agent. Drag to turn it."
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <defs>
        <radialGradient id="core-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#ffc940" stopOpacity="0.55" />
          <stop offset="0.5" stopColor="#ffe08a" stopOpacity="0.14" />
          <stop offset="1" stopColor="#ffe08a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="orbit-line" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff1c1" />
          <stop offset="1" stopColor="#ffe08a" />
        </linearGradient>
      </defs>

      <circle cx={C} cy={C} r={SHELL_R * 1.25} fill="url(#core-glow)" />
      <path d={ORBIT_BACK} fill="none" stroke="url(#orbit-line)" strokeWidth={1.4} opacity={0.35} />
      {agent[2] < 0 && agentDot}

      {/* Back of the shell, seen through the glass. */}
      {shell.filter((f) => !f.front).map((f) => (
        <g key={f.key}>
          <polygon points={f.points} fill="var(--facet-4)" opacity={0.55} />
          <polygon points={f.points} fill="none" stroke="var(--facet-edge)" strokeWidth={0.8} opacity={0.5} />
        </g>
      ))}

      {/* The core: solid, lit lime to teal. */}
      {core.filter((f) => f.front).map((f) => (
        <g key={f.key}>
          <polygon points={f.points} fill="#a87a12" />
          <polygon points={f.points} fill="#fff1c1" opacity={f.light} />
        </g>
      ))}

      {/* Front of the shell: translucent silver facets lit by one light. */}
      {shell.filter((f) => f.front).map((f) => (
        <g key={f.key}>
          <polygon points={f.points} fill="var(--facet-3)" opacity={0.42} />
          <polygon points={f.points} fill="var(--facet-1)" opacity={f.light * 0.5} />
          <polygon points={f.points} fill="none" stroke="var(--facet-edge)" strokeWidth={1.1} strokeLinejoin="round" />
        </g>
      ))}

      <path d={ORBIT_FRONT} fill="none" stroke="url(#orbit-line)" strokeWidth={1.8} opacity={0.9} />
      {agent[2] >= 0 && agentDot}
    </svg>
  );
}
