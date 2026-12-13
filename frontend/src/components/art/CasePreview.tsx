// 3D jewel case (spec 5.4): the front insert under the clear lid, the tray card
// with both spines folded round the sides, and the printed disc in the tray.
// All units are millimetres.
import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { preloadImages } from "../../lib/art/images";
import { renderDocToCanvas } from "../../lib/art/layout";
import { CASE, SPEC } from "../../lib/art/specs";
import type { ArtContext, ArtProject } from "../../lib/art/types";
import { Segmented, Slider } from "../ui";

const W = CASE.widthMm;
const H = CASE.heightMm;
const D = CASE.depthMm;
const TRAY = 7.2; // depth of the base (tray) part
const LID = 2.6;
const PX = 5; // texture pixels per mm

type View = "front" | "back" | "spine" | "free";
const VIEW_ANGLE: Record<Exclude<View, "free">, number> = { front: -0.45, back: Math.PI + 0.45, spine: -Math.PI / 2 + 0.25 };

interface Textures {
  front: THREE.Texture;
  backPanel: THREE.Texture;
  spineL: THREE.Texture;
  spineR: THREE.Texture;
  disc: THREE.Texture;
}

function canvasTex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function region(base: THREE.Texture, u0: number, u1: number): THREE.Texture {
  const t = base.clone();
  t.repeat.set(u1 - u0, 1);
  t.offset.set(u0, 0);
  t.needsUpdate = true;
  return t;
}

export default function CasePreview({ art, ctx }: { art: ArtProject; ctx: ArtContext }) {
  const [tex, setTex] = useState<Textures | null>(null);
  const [lid, setLid] = useState(0);
  const [view, setView] = useState<View>("front");

  useEffect(() => {
    let alive = true;
    (async () => {
      const srcs = [art.front, art.back, art.disc].flatMap((d) => d.layers.flatMap((l) => (l.type === "image" && l.src ? [l.src] : [])));
      await preloadImages(srcs);
      if (!alive) return;
      const back = canvasTex(renderDocToCanvas(art.back, ctx, PX));
      const bw = art.back.widthMm;
      const s = art.back.spineMm ?? SPEC.back.spineMm;
      setTex({
        front: canvasTex(renderDocToCanvas(art.front, ctx, PX)),
        backPanel: region(back, s / bw, (bw - s) / bw),
        spineL: region(back, 0, s / bw),
        spineR: region(back, (bw - s) / bw, 1),
        disc: canvasTex(renderDocToCanvas(art.disc, ctx, PX)),
      });
    })();
    return () => {
      alive = false;
    };
  }, [art, ctx]);

  return (
    <div className="relative h-[70vh] min-h-[420px] overflow-hidden rounded-lg" style={{ background: "radial-gradient(ellipse at 50% 35%, #3a3632 0%, #141312 70%)" }}>
      <Canvas camera={{ position: [0, 25, 290], fov: 32, near: 1, far: 3000 }} dpr={[1, 2]} gl={{ antialias: true, preserveDrawingBuffer: true }}>
        <ambientLight intensity={0.9} />
        <directionalLight position={[120, 160, 260]} intensity={2.2} />
        <directionalLight position={[-200, -60, -260]} intensity={1.1} />
        <pointLight position={[-60, 80, 120]} intensity={3000} distance={600} />
        {tex && <JewelCase tex={tex} lid={lid} view={view} />}
        <OrbitControls enablePan={false} minDistance={140} maxDistance={600} onStart={() => setView("free")} />
      </Canvas>
      {!tex && <div className="absolute inset-0 flex items-center justify-center text-sm text-muted">Rendering artwork…</div>}
      <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end gap-4 bg-gradient-to-t from-black/70 to-transparent p-4">
        <Segmented
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { value: "front", label: "Front" },
            { value: "back", label: "Back" },
            { value: "spine", label: "Spine" },
            { value: "free", label: "Free", title: "Drag to rotate, scroll to zoom" },
          ]}
        />
        <div className="w-48">
          <Slider label="Open the case" value={lid} min={0} max={1} onChange={setLid} format={(v) => `${Math.round(v * 110)}°`} />
        </div>
        <span className="ml-auto text-xs text-faint">Drag to turn · scroll to zoom</span>
      </div>
    </div>
  );
}

function JewelCase({ tex, lid, view }: { tex: Textures; lid: number; view: View }) {
  const group = useRef<THREE.Group>(null);
  const lidRef = useRef<THREE.Group>(null);
  const clear = useMemo(
    () => new THREE.MeshPhysicalMaterial({ color: "#ffffff", transparent: true, opacity: 0.12, roughness: 0.04, metalness: 0, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }),
    [],
  );
  const edge = useMemo(() => new THREE.MeshStandardMaterial({ color: "#d9e3e8", transparent: true, opacity: 0.35, roughness: 0.1 }), []);

  useFrame((_, dt) => {
    const g = group.current;
    if (g && view !== "free") {
      const target = VIEW_ANGLE[view];
      g.rotation.y += (target - g.rotation.y) * Math.min(1, dt * 6);
      g.rotation.x += (0.12 - g.rotation.x) * Math.min(1, dt * 6);
    }
    const l = lidRef.current;
    if (l) {
      const target = -lid * (110 * Math.PI) / 180;
      l.rotation.y += (target - l.rotation.y) * Math.min(1, dt * 10);
    }
  });

  const spineW = SPEC.back.spineMm;
  const cardH = SPEC.back.heightMm;
  const backZ = -D / 2;
  const panelW = SPEC.back.widthMm - 2 * spineW;

  return (
    <group ref={group} rotation={[0.12, VIEW_ANGLE.front, 0]}>
      {/* --- base / tray --- */}
      {/* back tray card, seen through the clear back */}
      <mesh position={[0, 0, backZ + 0.35]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[panelW, cardH]} />
        <meshStandardMaterial map={tex.backPanel} roughness={0.75} />
      </mesh>
      {/* spines fold round the sides of the tray */}
      <mesh position={[W / 2 - 0.35, 0, backZ + spineW / 2]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[spineW, cardH]} />
        <meshStandardMaterial map={tex.spineL} roughness={0.75} />
      </mesh>
      <mesh position={[-W / 2 + 0.35, 0, backZ + spineW / 2]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[spineW, cardH]} />
        <meshStandardMaterial map={tex.spineR} roughness={0.75} />
      </mesh>
      {/* black tray insert */}
      <mesh position={[0, 0, backZ + 1.4]}>
        <planeGeometry args={[W - 8, H - 6]} />
        <meshStandardMaterial color="#121212" roughness={0.55} />
      </mesh>
      <mesh position={[4, 0, backZ + 1.6]}>
        <circleGeometry args={[11, 48]} />
        <meshStandardMaterial color="#1c1c1c" roughness={0.4} />
      </mesh>
      {/* the disc: silver base with the printed face on top */}
      <group position={[4, 0, backZ + 3]}>
        <mesh>
          <ringGeometry args={[7.5, 60, 128]} />
          <meshStandardMaterial color="#c9ccd2" metalness={0.85} roughness={0.22} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0, 0.15]}>
          <planeGeometry args={[120, 120]} />
          <meshStandardMaterial map={tex.disc} transparent roughness={0.6} />
        </mesh>
      </group>
      {/* clear tray shell */}
      <mesh position={[0, 0, backZ + TRAY / 2]} material={clear}>
        <boxGeometry args={[W, H, TRAY]} />
      </mesh>

      {/* --- lid, hinged on the left front edge --- */}
      <group ref={lidRef} position={[-W / 2, 0, D / 2]}>
        <group position={[W / 2, 0, 0]}>
          <mesh position={[0, 0, -LID / 2]} material={clear}>
            <boxGeometry args={[W, H, LID]} />
          </mesh>
          {/* hinge strip */}
          <mesh position={[-W / 2 + 4, 0, -LID / 2]} material={edge}>
            <boxGeometry args={[8, H, LID + 0.2]} />
          </mesh>
          {/* front insert held in the lid's tabs */}
          <mesh position={[W / 2 - 2 - 60, 0, -LID + 0.25]}>
            <planeGeometry args={[120, 120]} />
            <meshStandardMaterial map={tex.front} roughness={0.7} />
          </mesh>
          {/* the back of the paper insert, seen when the lid is open */}
          <mesh position={[W / 2 - 2 - 60, 0, -LID + 0.2]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[120, 120]} />
            <meshStandardMaterial color="#efeae0" roughness={0.9} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
