import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Focus, Maximize2, Minimize2, RotateCcw, RotateCw, Camera, Layers } from "lucide-react";
import { DefectMarkers, type ProjectedAnchor } from "./DefectMarkers";
import type {
  DefectMarkerItem,
  InspectionPointId,
  InspectionPointStatus,
} from "./inspectionTypes";

export interface BottleCameraTarget {
  yaw: number;
  pitch: number;
  zoom: number;
  focusY: number;
}

export type ManufacturingStage =
  | "placement"
  | "filling"
  | "capping"
  | "labeling"
  | "showcase360"
  | "complete";

interface BottleViewer3DProps {
  mode: "manufacturing" | "inspection";
  manufacturingStage?: ManufacturingStage;
  stageProgress?: number; // 0..1 within current manufacturing stage
  activePoint: InspectionPointId;
  activeStatus: InspectionPointStatus;
  isScanning: boolean;
  fillFraction: number; // 0..1 normalized bottle liquid capacity ratio
  targetFillFraction?: number;
  cameraTarget?: BottleCameraTarget;
  showDefectMarkers?: boolean;
  showDimensions?: boolean;
  defects?: DefectMarkerItem[];
  selectedDefectId?: string | null;
  onSelectPoint?: (point: InspectionPointId) => void;
  onSelectDefect?: (defect: DefectMarkerItem) => void;
  onCloseDefect?: () => void;
  onRotationChange?: (deg: number, zoomPct: number) => void;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
  capacityLabel?: string;
}

const POINT_ANCHOR_3D: Record<InspectionPointId, { pos: THREE.Vector3; label: string }> = {
  cap: { pos: new THREE.Vector3(0.0, 1.38, 0.34), label: "Cap & Seal" },
  label: { pos: new THREE.Vector3(0.0, -0.46, 0.52), label: "Label" },
  body: { pos: new THREE.Vector3(-0.46, 0.42, 0.3), label: "Bottle Body" },
  fill: { pos: new THREE.Vector3(0.0, 1.06, 0.33), label: "Fill Level" },
};

const LABEL_CENTER_U = 500.5 / 1866;
const LABEL_ROTATION_Y_OFFSET = -LABEL_CENTER_U * Math.PI * 2;

function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0c1420);

  const addPanel = (
    color: number,
    intensity: number,
    pos: [number, number, number],
    rotY: number,
    w: number,
    h: number,
  ) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(...pos);
    mesh.rotation.y = rotY;
    envScene.add(mesh);
  };

  // High-contrast vertical studio rim softboxes for realistic glass specular edges & gold reflections
  addPanel(0xffffff, 4.4, [-4.2, 1.4, 3.4], 0.85, 1.5, 9.5);
  addPanel(0xfff5e0, 4.0, [4.3, 1.2, 3.1], -0.88, 1.4, 9.5);
  addPanel(0xe0f2fe, 2.8, [-2.2, 4.8, 1.8], 0.35, 3.5, 3.2);
  addPanel(0xfef3c7, 2.4, [0.8, 1.8, 6.2], 0, 0.75, 8.2);
  addPanel(0xffffff, 1.8, [0, 0.4, -5.8], Math.PI, 4.0, 6.5);
  addPanel(0x162231, 0.9, [0, -4.8, 0], 0, 14, 14);

  const renderTarget = pmrem.fromScene(envScene, 0.025);
  pmrem.dispose();
  return renderTarget.texture;
}

function createBackdropTexture(isDark: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(256, 230, 35, 256, 256, 360);
  if (isDark) {
    grad.addColorStop(0, "#101b29");
    grad.addColorStop(0.55, "#09111b");
    grad.addColorStop(1, "#050910");
  } else {
    grad.addColorStop(0, "#f5f1e8");
    grad.addColorStop(0.6, "#ebe5da");
    grad.addColorStop(1, "#ddd6c7");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBrushedGoldTextures(): { bumpTex: THREE.CanvasTexture; roughTex: THREE.CanvasTexture } {
  const w = 512;
  const h = 128;
  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext("2d")!;

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext("2d")!;

  bCtx.fillStyle = "#808080";
  bCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = "#3d3d3d";
  rCtx.fillRect(0, 0, w, h);

  // Ultra-fine horizontal circumferential lathe brushing for smooth champagne-gold vertical studio sheen
  for (let i = 0; i < 420; i++) {
    const y = Math.floor(((i * 37) % 100) * 1.28);
    const v = 122 + ((i * 23) % 18);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(0, y, w, 1);

    const rv = 46 + ((i * 19) % 24);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, y, w, 1);
  }

  const bumpTex = new THREE.CanvasTexture(bumpCanvas);
  bumpTex.wrapS = THREE.RepeatWrapping;
  bumpTex.wrapT = THREE.RepeatWrapping;
  const roughTex = new THREE.CanvasTexture(roughCanvas);
  roughTex.wrapS = THREE.RepeatWrapping;
  roughTex.wrapT = THREE.RepeatWrapping;
  return { bumpTex, roughTex };
}

function createRichCitrusJuiceTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  // Exact sampled amber-orange vertical gradient (#E5881E top -> #D46F14/#CD7A15 mid -> #A84D0C base)
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, "#E5881E");
  grad.addColorStop(0.26, "#D46F14");
  grad.addColorStop(0.72, "#CD7A15");
  grad.addColorStop(1.0, "#A84D0C");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;

  // Composite real sampled juice pulp patch directly (no multiply darkening!)
  const img = new Image();
  img.src = "/images/natures-best-juice-texture.png";
  img.onload = () => {
    ctx.globalAlpha = 0.78;
    ctx.drawImage(img, 0, 0, 512, 512);
    // Subtle vertical shoulder highlight (#E5881E) and bottom punt depth (#A84D0C)
    const overlayGrad = ctx.createLinearGradient(0, 0, 0, 512);
    overlayGrad.addColorStop(0.0, "rgba(229, 136, 30, 0.28)");
    overlayGrad.addColorStop(0.55, "rgba(212, 111, 20, 0.08)");
    overlayGrad.addColorStop(1.0, "rgba(168, 77, 12, 0.24)");
    ctx.fillStyle = overlayGrad;
    ctx.globalAlpha = 1;
    ctx.fillRect(0, 0, 512, 512);
    tex.needsUpdate = true;
  };

  return tex;
}

function bottleOuterRadiusAtY(y: number): number {
  if (y < -1.43) return 0.44;
  if (y < -1.28) return 0.485;
  if (y <= 0.38) return 0.5;
  if (y <= 0.96) {
    const t = (y - 0.38) / 0.58;
    // Smooth S-curve shoulder taper matching glass silhouette
    const s = t * t * (3 - 2 * t);
    return 0.5 - 0.185 * s;
  }
  return 0.312;
}

export function BottleViewer3D({
  mode,
  manufacturingStage = "complete",
  stageProgress = 1,
  activePoint,
  activeStatus,
  isScanning,
  fillFraction,
  targetFillFraction = 0.87,
  cameraTarget,
  showDefectMarkers = true,
  showDimensions = false,
  defects = [],
  selectedDefectId = null,
  onSelectPoint,
  onSelectDefect,
  onCloseDefect,
  onRotationChange,
  onCanvasReady,
  capacityLabel = "250 ML GLASS BOTTLE",
}: BottleViewer3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewSource, setViewSource] = useState<"3d" | "reference">("3d");
  const [projectedPoints, setProjectedPoints] = useState<Record<InspectionPointId, ProjectedAnchor>>({
    cap: { id: "cap", xPct: 50, yPct: 16, visible: true },
    label: { id: "label", xPct: 50, yPct: 56, visible: true },
    body: { id: "body", xPct: 38, yPct: 34, visible: true },
    fill: { id: "fill", xPct: 50, yPct: 24, visible: true },
  });
  const [projectedDefects, setProjectedDefects] = useState<Record<string, ProjectedAnchor>>({});
  const [webglReady, setWebglReady] = useState(true);
  const [hudStats, setHudStats] = useState({ yawDeg: 0, zoomPct: 100 });

  const stateRef = useRef({
    mode,
    manufacturingStage,
    stageProgress,
    activePoint,
    activeStatus,
    isScanning,
    fillFraction,
    targetFillFraction,
    defects,
    showDefectMarkers,
    onSelectPoint,
    onCloseDefect,
    onRotationChange,
  });
  stateRef.current = {
    mode,
    manufacturingStage,
    stageProgress,
    activePoint,
    activeStatus,
    isScanning,
    fillFraction,
    targetFillFraction,
    defects,
    showDefectMarkers,
    onSelectPoint,
    onCloseDefect,
    onRotationChange,
  };

  const orbitRef = useRef({
    targetYaw: 0,
    targetPitch: 0.06,
    targetZoom: 1.05,
    targetFocusY: 0,
    currentYaw: 0,
    currentPitch: 0.06,
    currentZoom: 1.05,
    currentFocusY: 0,
    dragging: false,
    movedDistance: 0,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    if (!cameraTarget) return;
    orbitRef.current.targetYaw = cameraTarget.yaw;
    orbitRef.current.targetPitch = cameraTarget.pitch;
    orbitRef.current.targetZoom = cameraTarget.zoom;
    orbitRef.current.targetFocusY = cameraTarget.focusY;
  }, [cameraTarget?.yaw, cameraTarget?.pitch, cameraTarget?.zoom, cameraTarget?.focusY]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglReady(false);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 500, container.clientHeight || 500);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.localClippingEnabled = true;
    renderer.domElement.className = "dv-three-canvas";
    container.appendChild(renderer.domElement);
    canvasRef.current = renderer.domElement;
    onCanvasReady?.(renderer.domElement);

    const envTexture = createStudioEnvironment(renderer);
    const scene = new THREE.Scene();
    scene.environment = envTexture;

    // Theme-aware studio backdrop texture so physical glass transmission refracts crisp studio lighting
    let currentIsDark = document.documentElement.classList.contains("dark");
    let bgTexture = createBackdropTexture(currentIsDark);
    scene.background = bgTexture;

    const themeObserver = new MutationObserver(() => {
      const nextIsDark = document.documentElement.classList.contains("dark");
      if (nextIsDark !== currentIsDark) {
        currentIsDark = nextIsDark;
        const old = bgTexture;
        bgTexture = createBackdropTexture(nextIsDark);
        scene.background = bgTexture;
        old.dispose();
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    const camera = new THREE.PerspectiveCamera(
      34,
      (container.clientWidth || 500) / Math.max(1, container.clientHeight || 500),
      0.1,
      50,
    );
    camera.position.set(0, 0.1, 6.2);

    // Multi-point studio lighting rig
    const ambient = new THREE.AmbientLight(0xfff7ed, 0.72);
    const keyLight = new THREE.DirectionalLight(0xfff6e5, 2.4);
    keyLight.position.set(3.4, 4.8, 4.9);
    const rimLeft = new THREE.DirectionalLight(0xe0f2fe, 1.55);
    rimLeft.position.set(-4.6, 2.5, -2.8);
    const rimRight = new THREE.DirectionalLight(0xfef3c7, 1.35);
    rimRight.position.set(4.5, 1.6, -2.6);
    const juiceGlowLight = new THREE.PointLight(0xe5881e, 0.85, 6.2);
    juiceGlowLight.position.set(0, -0.35, 2.1);
    scene.add(ambient, keyLight, rimLeft, rimRight, juiceGlowLight);

    // Optical inspection turntable
    const turntableGroup = new THREE.Group();
    scene.add(turntableGroup);

    const ringOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.012, 16, 72),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 }),
    );
    ringOuter.rotation.x = Math.PI / 2;
    ringOuter.position.y = -1.53;
    turntableGroup.add(ringOuter);

    const ringInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.012, 16, 64),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.65 }),
    );
    ringInner.rotation.x = Math.PI / 2;
    ringInner.position.y = -1.52;
    turntableGroup.add(ringInner);

    // Conveyor assembly track for Stage 1-4 manufacturing animation
    const conveyorGroup = new THREE.Group();
    const beltMesh = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 0.06, 1.35),
      new THREE.MeshStandardMaterial({ color: 0x161f2c, metalness: 0.65, roughness: 0.4 }),
    );
    beltMesh.position.y = -1.57;
    conveyorGroup.add(beltMesh);
    for (let i = -5; i <= 5; i++) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.065, 1.36),
        new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.85, roughness: 0.25 }),
      );
      strip.position.set(i * 0.5, -1.57, 0);
      conveyorGroup.add(strip);
    }
    scene.add(conveyorGroup);

    const bottleRoot = new THREE.Group();
    scene.add(bottleRoot);

    // =====================================================================
    // 1. NATURAL AMBER-ORANGE JUICE LIQUID CORE (#D46F14 / #E5881E / #A84D0C)
    // Inner opaque depth core ensures physical transmission render target sees
    // the exact rich juice beneath both liquid transmission (0.30) and glass (0.95).
    // =====================================================================
    const juiceTex = createRichCitrusJuiceTexture();
    const innerLiquidPoints: THREE.Vector2[] = [
      new THREE.Vector2(0.0, -1.36),
      new THREE.Vector2(0.452, -1.36),
      new THREE.Vector2(0.468, -1.26),
      new THREE.Vector2(0.468, 0.36),
      new THREE.Vector2(0.43, 0.57),
      new THREE.Vector2(0.364, 0.76),
      new THREE.Vector2(0.302, 0.96),
      new THREE.Vector2(0.284, 1.18),
      new THREE.Vector2(0.284, 1.24),
    ];
    const juiceGeo = new THREE.LatheGeometry(innerLiquidPoints, 56);
    const fillClipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.12);

    // Opaque inner core uses white base color so exact sampled #CD7A15/#D46F14 texture is not squared/darkened
    const juiceCoreMat = new THREE.MeshStandardMaterial({
      map: juiceTex,
      color: new THREE.Color("#FFFFFF"),
      emissive: new THREE.Color("#B85D0E"),
      emissiveIntensity: 0.2,
      roughness: 0.26,
      metalness: 0.0,
      clippingPlanes: [fillClipPlane],
      side: THREE.DoubleSide,
    });
    const juiceCoreMesh = new THREE.Mesh(juiceGeo, juiceCoreMat);
    juiceCoreMesh.scale.set(0.965, 0.995, 0.965);
    juiceCoreMesh.userData.partId = "fill";
    bottleRoot.add(juiceCoreMesh);

    const juiceMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#D46F14"),
      attenuationColor: new THREE.Color("#A84D0C"),
      attenuationDistance: 0.38,
      emissive: new THREE.Color("#8A3B08"),
      emissiveIntensity: 0.14,
      roughness: 0.24,
      metalness: 0.0,
      transmission: 0.3,
      ior: 1.34,
      thickness: 0.48,
      sheen: 0.45,
      sheenColor: new THREE.Color("#E5881E"),
      clippingPlanes: [fillClipPlane],
      side: THREE.DoubleSide,
    });
    const juiceMesh = new THREE.Mesh(juiceGeo, juiceMat);
    juiceMesh.userData.partId = "fill";
    bottleRoot.add(juiceMesh);

    // Top liquid meniscus surface (#E5881E upper highlight)
    const meniscusMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.455, 0.455, 0.022, 48),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color("#E5881E"),
        attenuationColor: new THREE.Color("#A84D0C"),
        attenuationDistance: 0.38,
        emissive: new THREE.Color("#8A3B08"),
        emissiveIntensity: 0.18,
        roughness: 0.14,
        metalness: 0.0,
        ior: 1.34,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      }),
    );
    meniscusMesh.userData.partId = "fill";
    bottleRoot.add(meniscusMesh);

    // Crisp #F3A638 curved glass-to-liquid refraction rim at liquid surface line
    const meniscusRefractionRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.456, 0.014, 16, 64),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color("#F3A638"),
        emissive: new THREE.Color("#E5881E"),
        emissiveIntensity: 0.45,
        roughness: 0.06,
        clearcoat: 1.0,
        envMapIntensity: 1.7,
      }),
    );
    meniscusRefractionRing.rotation.x = Math.PI / 2;
    meniscusRefractionRing.userData.partId = "fill";
    bottleRoot.add(meniscusRefractionRing);

    // Invisible upper-neck hit zone for easy click selection on Fill Level
    const fillHitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.33, 0.35, 0.34, 24),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    fillHitMesh.position.y = 1.06;
    fillHitMesh.userData.partId = "fill";
    bottleRoot.add(fillHitMesh);

    // =====================================================================
    // 2. CRYSTAL-CLEAR PHYSICAL FLINT GLASS BOTTLE + THICK PUNT + THREADS
    // =====================================================================
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#FFFFFF"),
      transmission: 0.95,
      ior: 1.52,
      thickness: 0.35,
      roughness: 0.06,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.45,
      attenuationColor: new THREE.Color("#E5E7EB"),
      attenuationDistance: 3.6,
      transparent: false,
      side: THREE.DoubleSide,
    });

    const bottlePoints: THREE.Vector2[] = [
      new THREE.Vector2(0.0, -1.5),
      new THREE.Vector2(0.41, -1.5),
      new THREE.Vector2(0.468, -1.46),
      new THREE.Vector2(0.495, -1.4),
      new THREE.Vector2(0.502, -1.28),
      new THREE.Vector2(0.502, 0.36),
      new THREE.Vector2(0.496, 0.44),
      new THREE.Vector2(0.456, 0.59),
      new THREE.Vector2(0.39, 0.76),
      new THREE.Vector2(0.326, 0.96),
      new THREE.Vector2(0.308, 1.15),
      new THREE.Vector2(0.312, 1.225),
      new THREE.Vector2(0.336, 1.255), // Flared glass collar seat right under rolled cap lip
      new THREE.Vector2(0.33, 1.272),
      new THREE.Vector2(0.288, 1.295), // Stepped well inside closed gold cap body
      new THREE.Vector2(0.288, 1.355),
      new THREE.Vector2(0.264, 1.355), // Inner neck glass wall thickness
      new THREE.Vector2(0.264, 1.02),
    ];
    const glassGeo = new THREE.LatheGeometry(bottlePoints, 72);
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    glassMesh.userData.partId = "body";
    bottleRoot.add(glassMesh);

    // Thick refractive clear glass bottom punt dome (#E5E7EB glass refraction)
    const puntPoints: THREE.Vector2[] = [
      new THREE.Vector2(0.0, -1.43),
      new THREE.Vector2(0.28, -1.43),
      new THREE.Vector2(0.455, -1.49),
      new THREE.Vector2(0.485, -1.44),
      new THREE.Vector2(0.495, -1.36),
      new THREE.Vector2(0.445, -1.36),
      new THREE.Vector2(0.25, -1.39),
      new THREE.Vector2(0.0, -1.39),
    ];
    const puntGeo = new THREE.LatheGeometry(puntPoints, 64);
    const puntMat = new THREE.MeshPhysicalMaterial({
      color: 0xe5e7eb,
      transmission: 0.95,
      ior: 1.52,
      thickness: 0.52,
      roughness: 0.05,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.65,
      attenuationColor: new THREE.Color(0xdbeafe),
      attenuationDistance: 2.2,
    });
    const puntMesh = new THREE.Mesh(puntGeo, puntMat);
    puntMesh.userData.partId = "body";
    bottleRoot.add(puntMesh);

    // Crisp helical glass screw threads & tamper collar below gold cap
    const threadMat = new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      transmission: 0.92,
      ior: 1.52,
      thickness: 0.18,
      roughness: 0.05,
      clearcoat: 1.0,
      envMapIntensity: 1.75,
    });
    const threadOne = new THREE.Mesh(new THREE.TorusGeometry(0.318, 0.011, 14, 56), threadMat);
    threadOne.rotation.set(Math.PI / 2 + 0.045, 0, 0);
    threadOne.position.y = 1.222;
    threadOne.userData.partId = "body";
    bottleRoot.add(threadOne);

    const threadTwo = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.014, 14, 56), threadMat);
    threadTwo.rotation.set(Math.PI / 2, 0, 0);
    threadTwo.position.y = 1.258;
    threadTwo.userData.partId = "cap";
    bottleRoot.add(threadTwo);

    // Subtle chilled condensation water droplets (InstancedMesh on neck, shoulder & lower glass heel)
    const dropletCount = 148;
    const dropletGeo = new THREE.SphereGeometry(1, 10, 8);
    const dropletMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      transmission: 0.93,
      ior: 1.33,
      thickness: 0.06,
      roughness: 0.03,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.85,
    });
    const dropletMesh = new THREE.InstancedMesh(dropletGeo, dropletMat, dropletCount);
    dropletMesh.userData.partId = "body";
    const dummy = new THREE.Object3D();
    for (let i = 0; i < dropletCount; i++) {
      // Cluster droplets mainly across upper shoulder/neck (0.38..1.16) and lower glass rim (-1.38..-1.26)
      const inLowerZone = i % 5 === 0;
      const y = inLowerZone
        ? -1.38 + (((i * 23) % 100) / 100) * 0.11
        : 0.38 + (((i * 41) % 100) / 100) * 0.78;
      const angle = ((i * 137.508) * Math.PI) / 180; // Golden-angle natural distribution
      const r = bottleOuterRadiusAtY(y) + 0.002;
      const dropRadius = 0.0065 + ((i * 17) % 10) * 0.0009;
      dummy.position.set(Math.sin(angle) * r, y, Math.cos(angle) * r);
      dummy.lookAt(Math.sin(angle) * (r + 1), y, Math.cos(angle) * (r + 1));
      dummy.scale.set(dropRadius, dropRadius * 1.15, dropRadius * 0.55);
      dummy.updateMatrix();
      dropletMesh.setMatrixAt(i, dummy.matrix);
    }
    dropletMesh.instanceMatrix.needsUpdate = true;
    bottleRoot.add(dropletMesh);

    // =====================================================================
    // 3. NATURE'S BEST SHARP CYLINDRICAL WRAP LABEL
    // =====================================================================
    const texLoader = new THREE.TextureLoader();
    const labelTex = texLoader.load("/images/natures-best-label-360.png");
    labelTex.colorSpace = THREE.SRGBColorSpace;
    labelTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    const maskWidth = 128;
    const maskData = new Uint8Array(maskWidth * 4).fill(255);
    const wrapAlphaTex = new THREE.DataTexture(maskData, maskWidth, 1, THREE.RGBAFormat);
    wrapAlphaTex.needsUpdate = true;

    const labelGeo = new THREE.CylinderGeometry(0.506, 0.506, 1.57, 64, 1, true);
    const labelMat = new THREE.MeshPhysicalMaterial({
      map: labelTex,
      alphaMap: wrapAlphaTex,
      transparent: true,
      roughness: 0.28,
      metalness: 0.03,
      clearcoat: 0.28,
      clearcoatRoughness: 0.18,
      envMapIntensity: 0.65,
      side: THREE.DoubleSide,
    });
    const labelMesh = new THREE.Mesh(labelGeo, labelMat);
    labelMesh.position.y = -0.455;
    labelMesh.rotation.y = LABEL_ROTATION_Y_OFFSET;
    labelMesh.userData.partId = "label";
    bottleRoot.add(labelMesh);

    // =====================================================================
    // 4. SOLID OPAQUE BRUSHED GOLD CAP (Seated Flush on Glass Neck Collar)
    // Upward Lathe winding (-Y -> +Y) ensures outward FrontSide normals so cap is 100% solid.
    // =====================================================================
    const capGroup = new THREE.Group();
    const { bumpTex: capBumpTex, roughTex: capRoughTex } = createBrushedGoldTextures();
    const capPoints: THREE.Vector2[] = [
      new THREE.Vector2(0.0, 1.264),    // Closed opaque bottom base inside seal
      new THREE.Vector2(0.344, 1.264),  // Seated flush against upper glass collar
      new THREE.Vector2(0.362, 1.272),  // Rolled bottom bead swell
      new THREE.Vector2(0.363, 1.286),
      new THREE.Vector2(0.356, 1.298),
      new THREE.Vector2(0.353, 1.425),  // Solid cylindrical skirt wall
      new THREE.Vector2(0.348, 1.448),  // Smooth beveled top shoulder
      new THREE.Vector2(0.332, 1.466),
      new THREE.Vector2(0.305, 1.474),
      new THREE.Vector2(0.0, 1.474),    // Closed solid crown top
    ];
    const capGeo = new THREE.LatheGeometry(capPoints, 72);
    capGeo.computeVertexNormals();
    const capMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#D4AF37"),
      metalness: 0.85,
      roughness: 0.28,
      roughnessMap: capRoughTex,
      bumpMap: capBumpTex,
      bumpScale: 0.0018,
      envMapIntensity: 1.2,
      transparent: false,
      opacity: 1.0,
      transmission: 0,
      side: THREE.FrontSide,
      depthWrite: true,
    });
    const capMesh = new THREE.Mesh(capGeo, capMat);
    capMesh.userData.partId = "cap";
    capMesh.renderOrder = 5;
    capGroup.add(capMesh);

    // Rolled bottom lip/bead torus flush against upper glass collar ring
    const capRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.354, 0.012, 18, 72),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color("#D4AF37"),
        metalness: 0.85,
        roughness: 0.28,
        envMapIntensity: 1.2,
        transparent: false,
        opacity: 1.0,
        transmission: 0,
        side: THREE.FrontSide,
        depthWrite: true,
      }),
    );
    capRim.rotation.x = Math.PI / 2;
    capRim.position.y = 1.274;
    capRim.userData.partId = "cap";
    capRim.renderOrder = 5;
    capGroup.add(capRim);

    const capSealShadow = new THREE.Mesh(
      new THREE.TorusGeometry(0.335, 0.008, 12, 64),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color("#3D2C0A"),
        metalness: 0.45,
        roughness: 0.6,
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
      }),
    );
    capSealShadow.rotation.x = Math.PI / 2;
    capSealShadow.position.y = 1.262;
    capSealShadow.userData.partId = "cap";
    capGroup.add(capSealShadow);
    bottleRoot.add(capGroup);

    // =====================================================================
    // 5. REGION HIGHLIGHT & LASER SCAN RINGS
    // =====================================================================
    const highlightGroup = new THREE.Group();
    bottleRoot.add(highlightGroup);

    const regionRingMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const regionRingOne = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.011, 14, 72),
      regionRingMat,
    );
    regionRingOne.rotation.x = Math.PI / 2;
    highlightGroup.add(regionRingOne);

    const regionRingTwo = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.008, 14, 72),
      regionRingMat,
    );
    regionRingTwo.rotation.x = Math.PI / 2;
    highlightGroup.add(regionRingTwo);

    const scanRingMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.9,
    });
    const scanRing = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.009, 12, 72), scanRingMat);
    scanRing.rotation.x = Math.PI / 2;
    highlightGroup.add(scanRing);

    const streamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.04, 1.8, 24),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color("#E5881E"),
        emissive: new THREE.Color("#8A3B08"),
        emissiveIntensity: 0.18,
        roughness: 0.16,
        ior: 1.34,
        clearcoat: 0.85,
      }),
    );
    streamMesh.visible = false;
    bottleRoot.add(streamMesh);

    const nozzleMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.055, 0.36, 24),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.9, roughness: 0.2 }),
    );
    nozzleMesh.position.set(0, 1.82, 0);
    nozzleMesh.visible = false;
    scene.add(nozzleMesh);

    // Raycaster & pointer interaction
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    const onPointerDown = (e: PointerEvent) => {
      if (stateRef.current.mode === "manufacturing") return;
      orbitRef.current.dragging = true;
      orbitRef.current.movedDistance = 0;
      orbitRef.current.lastX = e.clientX;
      orbitRef.current.lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!orbitRef.current.dragging) return;
      const dx = e.clientX - orbitRef.current.lastX;
      const dy = e.clientY - orbitRef.current.lastY;
      orbitRef.current.movedDistance += Math.hypot(dx, dy);
      orbitRef.current.lastX = e.clientX;
      orbitRef.current.lastY = e.clientY;

      orbitRef.current.targetYaw += dx * 0.011;
      orbitRef.current.targetPitch = Math.max(
        -0.45,
        Math.min(0.6, orbitRef.current.targetPitch + dy * 0.006),
      );
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!orbitRef.current.dragging) return;
      orbitRef.current.dragging = false;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }

      if (orbitRef.current.movedDistance < 6) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(
          [capMesh, capRim, threadTwo, labelMesh, fillHitMesh, meniscusMesh, glassMesh, puntMesh],
          false,
        );
        if (hits.length > 0 && stateRef.current.onSelectPoint) {
          const hitPart = hits[0].object.userData?.partId as InspectionPointId | undefined;
          if (hitPart) {
            stateRef.current.onSelectPoint(hitPart);
            return;
          }
        }
        stateRef.current.onCloseDefect?.();
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (stateRef.current.mode === "manufacturing") return;
      e.preventDefault();
      orbitRef.current.targetZoom = Math.max(
        0.78,
        Math.min(2.35, orbitRef.current.targetZoom - e.deltaY * 0.0011),
      );
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 500;
      const h = Math.max(1, container.clientHeight || 500);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    const setFillLevel = (fraction: number, waveTime: number) => {
      const clamped = Math.max(0, Math.min(1.03, fraction));
      const yMin = -1.36;
      const yMax = 1.21;
      const yLevel = yMin + (yMax - yMin) * clamped;
      const waveOffset = clamped > 0.02 && clamped < 1 ? Math.sin(waveTime * 5.2) * 0.007 : 0;
      const worldLevel = yLevel + waveOffset;
      const worldPos = new THREE.Vector3(0, worldLevel, 0);
      bottleRoot.localToWorld(worldPos);
      fillClipPlane.set(new THREE.Vector3(0, -1, 0), worldPos.y);

      if (clamped <= 0.01) {
        juiceCoreMesh.visible = false;
        juiceMesh.visible = false;
        meniscusMesh.visible = false;
        meniscusRefractionRing.visible = false;
      } else {
        juiceCoreMesh.visible = true;
        juiceMesh.visible = true;
        meniscusMesh.visible = true;
        meniscusRefractionRing.visible = true;
        meniscusMesh.position.y = yLevel + waveOffset;
        meniscusRefractionRing.position.y = yLevel + waveOffset + 0.004;

        let r = 0.466;
        if (yLevel > 0.36 && yLevel <= 0.96) {
          const t = (yLevel - 0.36) / 0.6;
          r = 0.466 - 0.172 * t;
        } else if (yLevel > 0.96) {
          r = 0.284;
        }
        const scaleDisc = r / 0.455;
        meniscusMesh.scale.set(scaleDisc, 1, scaleDisc);
        const scaleRing = r / 0.456;
        meniscusRefractionRing.scale.set(scaleRing, scaleRing, 1);
      }
      return yLevel;
    };

    const setLabelWrapProgress = (p: number) => {
      if (p <= 0.005) {
        labelMesh.visible = false;
        return;
      }
      labelMesh.visible = true;
      const halfSpan = Math.min(1, p) * 0.5;
      let changed = false;
      for (let i = 0; i < maskWidth; i++) {
        const u = i / (maskWidth - 1);
        let d = Math.abs(u - LABEL_CENTER_U);
        if (d > 0.5) d = 1 - d;
        const val = d <= halfSpan ? 255 : 0;
        const idx = i * 4;
        if (maskData[idx] !== val) {
          maskData[idx] = val;
          maskData[idx + 1] = val;
          maskData[idx + 2] = val;
          maskData[idx + 3] = val;
          changed = true;
        }
      }
      if (changed) wrapAlphaTex.needsUpdate = true;
    };

    let rafId = 0;
    let frameCounter = 0;
    const clock = new THREE.Clock();
    const tmpVec = new THREE.Vector3();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.elapsedTime;
      const st = stateRef.current;

      if (st.mode === "manufacturing") {
        conveyorGroup.visible = true;
        highlightGroup.visible =
          st.manufacturingStage === "capping" || st.manufacturingStage === "labeling";
        nozzleMesh.visible = st.manufacturingStage === "filling";

        const p = Math.max(0, Math.min(1, st.stageProgress));
        const ease = p * p * (3 - 2 * p);

        if (st.manufacturingStage === "placement") {
          bottleRoot.position.set(-2.6 * (1 - ease), 0, 0);
          bottleRoot.rotation.set(0, -0.3 * (1 - ease), 0);
          setFillLevel(0, elapsed);
          dropletMesh.visible = false;
          capGroup.visible = false;
          setLabelWrapProgress(0);
          streamMesh.visible = false;
          orbitRef.current.targetYaw = 0;
          orbitRef.current.targetPitch = 0.08;
          orbitRef.current.targetZoom = 1.02;
          orbitRef.current.targetFocusY = 0;
        } else if (st.manufacturingStage === "filling") {
          bottleRoot.position.set(0, 0, 0);
          bottleRoot.rotation.set(0, Math.sin(elapsed * 0.9) * 0.12, 0);
          const fillVal = ease * st.targetFillFraction;
          const yMeniscus = setFillLevel(fillVal, elapsed);
          dropletMesh.visible = p > 0.35;
          capGroup.visible = false;
          setLabelWrapProgress(0);
          if (p > 0.04 && p < 0.96) {
            streamMesh.visible = true;
            const streamTop = 1.66;
            const streamLen = Math.max(0.15, streamTop - yMeniscus);
            streamMesh.scale.set(1, streamLen / 1.8, 1);
            streamMesh.position.y = yMeniscus + streamLen * 0.5;
          } else {
            streamMesh.visible = false;
          }
          orbitRef.current.targetYaw = 0.15;
          orbitRef.current.targetPitch = 0.08;
          orbitRef.current.targetZoom = 1.12;
          orbitRef.current.targetFocusY = 0.15;
        } else if (st.manufacturingStage === "capping") {
          bottleRoot.position.set(0, 0, 0);
          bottleRoot.rotation.set(0, 0, 0);
          setFillLevel(st.targetFillFraction, elapsed);
          dropletMesh.visible = true;
          setLabelWrapProgress(0);
          streamMesh.visible = false;

          capGroup.visible = true;
          const capDrop = 1.05 * (1 - Math.min(1, p / 0.72));
          capGroup.position.y = capDrop;
          capGroup.rotation.y = p * Math.PI * 4;

          regionRingOne.position.y = 1.33;
          regionRingOne.scale.setScalar(0.68 + Math.sin(elapsed * 8) * 0.04);
          regionRingTwo.position.y = 1.44;
          regionRingTwo.scale.setScalar(0.68);
          regionRingMat.color.setHex(0xf59e0b);
          scanRing.position.y = 1.37;
          scanRing.scale.setScalar(0.75 + (p > 0.72 ? (p - 0.72) * 0.8 : 0));
          orbitRef.current.targetYaw = 0.22;
          orbitRef.current.targetPitch = 0.24;
          orbitRef.current.targetZoom = 1.38;
          orbitRef.current.targetFocusY = 0.95;
        } else if (st.manufacturingStage === "labeling") {
          bottleRoot.position.set(0, 0, 0);
          bottleRoot.rotation.set(0, Math.sin(p * Math.PI * 2) * 0.35, 0);
          setFillLevel(st.targetFillFraction, elapsed);
          dropletMesh.visible = true;
          capGroup.visible = true;
          capGroup.position.y = 0;
          capGroup.rotation.y = 0;
          streamMesh.visible = false;
          setLabelWrapProgress(ease);

          regionRingOne.position.y = 0.33;
          regionRingOne.scale.setScalar(1.0);
          regionRingTwo.position.y = -1.24;
          regionRingTwo.scale.setScalar(1.0);
          regionRingMat.color.setHex(0xf59e0b);
          scanRing.position.y = -1.24 + ((elapsed * 0.9) % 1) * 1.57;
          scanRing.scale.setScalar(1.02);
          orbitRef.current.targetYaw = 0;
          orbitRef.current.targetPitch = 0.05;
          orbitRef.current.targetZoom = 1.24;
          orbitRef.current.targetFocusY = -0.4;
        } else {
          bottleRoot.position.set(0, 0, 0);
          bottleRoot.rotation.set(0, ease * Math.PI * 2, 0);
          setFillLevel(st.targetFillFraction, elapsed);
          dropletMesh.visible = true;
          capGroup.visible = true;
          capGroup.position.y = 0;
          capGroup.rotation.y = 0;
          streamMesh.visible = false;
          setLabelWrapProgress(1);
          highlightGroup.visible = false;
          orbitRef.current.targetYaw = 0;
          orbitRef.current.targetPitch = 0.06;
          orbitRef.current.targetZoom = 1.05;
          orbitRef.current.targetFocusY = 0;
        }
      } else {
        conveyorGroup.visible = false;
        nozzleMesh.visible = false;
        streamMesh.visible = false;
        bottleRoot.position.set(0, 0, 0);
        dropletMesh.visible = true;
        capGroup.visible = true;
        capGroup.position.y = 0;
        capGroup.rotation.y = 0;
        setLabelWrapProgress(1);

        const meniscusY = setFillLevel(st.fillFraction, elapsed);

        if (!orbitRef.current.dragging && st.activePoint === "body" && st.isScanning) {
          orbitRef.current.targetYaw += dt * 1.25;
        }

        bottleRoot.rotation.set(orbitRef.current.currentPitch, orbitRef.current.currentYaw, 0);
        turntableGroup.rotation.y = orbitRef.current.currentYaw;

        highlightGroup.visible = true;
        const ringColor =
          st.activeStatus === "DEFECT"
            ? 0xef4444
            : st.activeStatus === "CHECK"
              ? 0xf59e0b
              : st.activeStatus === "OK" && !st.isScanning
                ? 0x10b981
                : 0xf59e0b;
        regionRingMat.color.setHex(ringColor);
        regionRingMat.opacity = st.isScanning ? 0.65 + Math.sin(elapsed * 7) * 0.25 : 0.85;

        if (st.activePoint === "cap") {
          regionRingOne.position.y = 1.262;
          regionRingOne.scale.setScalar(0.72);
          regionRingTwo.position.y = 1.48;
          regionRingTwo.scale.setScalar(0.72);
          scanRing.visible = st.isScanning;
          scanRing.position.y = 1.265 + ((Math.sin(elapsed * 4.5) + 1) * 0.5) * 0.21;
          scanRing.scale.setScalar(0.74);
        } else if (st.activePoint === "label") {
          regionRingOne.position.y = 0.33;
          regionRingOne.scale.setScalar(1.0);
          regionRingTwo.position.y = -1.24;
          regionRingTwo.scale.setScalar(1.0);
          scanRing.visible = st.isScanning;
          scanRing.position.y = -1.24 + ((Math.sin(elapsed * 3.2) + 1) * 0.5) * 1.57;
          scanRing.scale.setScalar(1.02);
        } else if (st.activePoint === "body") {
          regionRingOne.position.y = 1.1;
          regionRingOne.scale.setScalar(0.72);
          regionRingTwo.position.y = -1.42;
          regionRingTwo.scale.setScalar(0.95);
          scanRing.visible = st.isScanning;
          const tScan = (Math.sin(elapsed * 2.6) + 1) * 0.5;
          scanRing.position.y = -1.4 + tScan * 2.6;
          scanRing.scale.setScalar(tScan > 0.72 ? 0.72 : 1.02);
        } else {
          regionRingOne.position.y = meniscusY;
          regionRingOne.scale.setScalar(meniscusY > 0.9 ? 0.65 : 0.96);
          regionRingTwo.position.y = -1.36 + 2.57 * st.targetFillFraction;
          regionRingTwo.scale.setScalar(0.64);
          scanRing.visible = st.isScanning;
          scanRing.position.y = meniscusY + Math.sin(elapsed * 5) * 0.14;
          scanRing.scale.setScalar(0.68);
        }
      }

      const orb = orbitRef.current;
      const damp = 1 - Math.exp(-7.5 * dt);
      orb.currentYaw += (orb.targetYaw - orb.currentYaw) * damp;
      orb.currentPitch += (orb.targetPitch - orb.currentPitch) * damp;
      orb.currentZoom += (orb.targetZoom - orb.currentZoom) * damp;
      orb.currentFocusY += (orb.targetFocusY - orb.currentFocusY) * damp;

      if (st.mode === "inspection") {
        bottleRoot.rotation.set(orb.currentPitch, orb.currentYaw, 0);
      }

      const baseDist = 5.95 / Math.max(0.7, orb.currentZoom);
      camera.position.set(0, orb.currentFocusY * 0.82, baseDist);
      camera.lookAt(0, orb.currentFocusY * 0.82, 0);

      renderer.render(scene, camera);

      frameCounter++;
      if (st.mode === "inspection" && frameCounter % 2 === 0) {
        bottleRoot.updateMatrixWorld();

        const nextPts = {} as Record<InspectionPointId, ProjectedAnchor>;
        (Object.keys(POINT_ANCHOR_3D) as InspectionPointId[]).forEach((pid) => {
          tmpVec.copy(POINT_ANCHOR_3D[pid].pos);
          if (pid === "fill") {
            tmpVec.y = -1.36 + 2.57 * Math.max(0.05, Math.min(1, st.fillFraction));
          }
          tmpVec.applyMatrix4(bottleRoot.matrixWorld);
          const camDirZ = tmpVec.z;
          tmpVec.project(camera);
          const xPct = (tmpVec.x * 0.5 + 0.5) * 100;
          const yPct = (-tmpVec.y * 0.5 + 0.5) * 100;
          nextPts[pid] = {
            id: pid,
            xPct: Math.max(8, Math.min(92, xPct)),
            yPct: Math.max(7, Math.min(92, yPct)),
            visible: camDirZ > -0.25 && xPct >= 4 && xPct <= 96 && yPct >= 4 && yPct <= 96,
          };
        });
        setProjectedPoints(nextPts);

        if (st.showDefectMarkers && st.defects.length > 0) {
          const nextDef: Record<string, ProjectedAnchor> = {};
          st.defects.forEach((def) => {
            tmpVec.set(def.position3D[0], def.position3D[1], def.position3D[2]);
            tmpVec.applyMatrix4(bottleRoot.matrixWorld);
            const camDirZ = tmpVec.z;
            tmpVec.project(camera);
            const xPct = (tmpVec.x * 0.5 + 0.5) * 100;
            const yPct = (-tmpVec.y * 0.5 + 0.5) * 100;
            nextDef[def.id] = {
              id: def.id,
              xPct: Math.max(8, Math.min(92, xPct)),
              yPct: Math.max(8, Math.min(92, yPct)),
              visible: camDirZ > -0.18 && xPct >= 4 && xPct <= 96 && yPct >= 4 && yPct <= 96,
            };
          });
          setProjectedDefects(nextDef);
        } else {
          setProjectedDefects({});
        }

        if (frameCounter % 6 === 0) {
          const normDeg = Math.round(((orb.currentYaw * 180) / Math.PI) % 360);
          const zoomPct = Math.round(orb.currentZoom * 100);
          setHudStats({ yawDeg: normDeg, zoomPct });
          st.onRotationChange?.(normDeg, zoomPct);
        }
      }
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      themeObserver.disconnect();
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      onCanvasReady?.(null);
      bgTexture.dispose();
      envTexture.dispose();
      glassGeo.dispose();
      glassMat.dispose();
      puntGeo.dispose();
      puntMat.dispose();
      threadMat.dispose();
      dropletGeo.dispose();
      dropletMat.dispose();
      juiceGeo.dispose();
      juiceCoreMat.dispose();
      juiceMat.dispose();
      juiceTex.dispose();
      labelGeo.dispose();
      labelMat.dispose();
      labelTex.dispose();
      wrapAlphaTex.dispose();
      capGeo.dispose();
      capMat.dispose();
      capBumpTex.dispose();
      capRoughTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const nudgeYaw = (deltaRad: number) => {
    orbitRef.current.targetYaw += deltaRad;
  };
  const nudgeZoom = (delta: number) => {
    orbitRef.current.targetZoom = Math.max(0.78, Math.min(2.35, orbitRef.current.targetZoom + delta));
  };
  const resetOrbit = () => {
    orbitRef.current.targetYaw = 0;
    orbitRef.current.targetPitch = 0.06;
    orbitRef.current.targetZoom = 1.05;
    orbitRef.current.targetFocusY = 0;
  };

  const regionHighlightClass =
    activeStatus === "DEFECT"
      ? "is-defect"
      : activeStatus === "CHECK"
        ? "is-check"
        : activeStatus === "OK" && !isScanning
          ? "is-ok"
          : "is-gold";

  return (
    <div className="product-visual dv-bottle-stage" aria-label="Interactive 3D Nature's Best Orange Juice glass bottle">
      <div className="dv-three-mount" ref={mountRef} style={{ opacity: viewSource === "3d" && webglReady ? 1 : 0 }} />

      {(viewSource === "reference" || !webglReady) && (
        <div className="dv-ref-photo-wrap">
          <img
            src="/images/natures-best-bottle.png"
            alt="Nature's Best 100% Natural Orange Juice crystal glass reference bottle"
            className="dv-ref-photo-img"
          />
          <span className="dv-ref-badge">
            UPLOADED PRODUCT REFERENCE · {webglReady ? "2D PHOTO" : "WEBGL FALLBACK"}
          </span>
        </div>
      )}

      <div className="visual-vignette" />
      <div className="product-orbit product-orbit-one" />
      <div className="product-orbit product-orbit-two" />

      {mode === "inspection" && viewSource === "3d" && (
        <>
          <div className={`dv-region-scanner point-${activePoint} ${regionHighlightClass} ${isScanning ? "is-scanning" : ""}`}>
            <span className="dv-scan-beam" />
            {activePoint === "label" && <span className="dv-scan-beam-v" />}
            {activePoint === "fill" && (
              <span className="dv-fill-gauge-line">
                <b>TARGET {(targetFillFraction * 100).toFixed(0)}% VOL</b>
              </span>
            )}
          </div>

          {(Object.keys(POINT_ANCHOR_3D) as InspectionPointId[]).map((pid) => {
            const pt = projectedPoints[pid];
            if (!pt || !pt.visible) return null;
            const isActive = activePoint === pid;
            return (
              <button
                key={pid}
                type="button"
                aria-label={`Inspect ${POINT_ANCHOR_3D[pid].label}`}
                className={`product-marker dv-projected-marker ${isActive ? "is-active" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPoint?.(pid);
                }}
                style={{ left: `${pt.xPct}%`, top: `${pt.yPct}%` }}
              >
                <span />
                {isActive && <b>{POINT_ANCHOR_3D[pid].label}</b>}
              </button>
            );
          })}

          {showDefectMarkers && onSelectDefect && onCloseDefect && (
            <DefectMarkers
              defects={defects}
              projectedDefects={projectedDefects}
              selectedDefectId={selectedDefectId ?? null}
              activePoint={activePoint}
              onSelectDefect={onSelectDefect}
              onCloseDetail={onCloseDefect}
            />
          )}
        </>
      )}

      {showDimensions && mode === "inspection" && (
        <>
          <div className="dimension-line dimension-height"><span />198 mm</div>
          <div className="dimension-line dimension-width"><span />64 mm</div>
        </>
      )}

      {mode === "inspection" && (
        <div className="dv-stage-hud-top">
          <span className="dv-mesh-tag">
            <Layers size={12} /> 360° FLINT GLASS · {hudStats.yawDeg}° · {hudStats.zoomPct}%
          </span>
          <div className="dv-stage-toolbar">
            <button
              type="button"
              onClick={() => nudgeYaw(-Math.PI / 4)}
              title="Rotate left"
              aria-label="Rotate bottle left"
            >
              <RotateCcw size={13} />
            </button>
            <button
              type="button"
              onClick={() => nudgeYaw(Math.PI / 4)}
              title="Rotate right"
              aria-label="Rotate bottle right"
            >
              <RotateCw size={13} />
            </button>
            <button
              type="button"
              onClick={() => nudgeZoom(0.22)}
              title="Zoom in"
              aria-label="Zoom in"
            >
              <Maximize2 size={13} />
            </button>
            <button
              type="button"
              onClick={() => nudgeZoom(-0.22)}
              title="Zoom out"
              aria-label="Zoom out"
            >
              <Minimize2 size={13} />
            </button>
            <button
              type="button"
              onClick={resetOrbit}
              title="Reset view"
              aria-label="Reset 3D camera"
            >
              <Focus size={13} />
            </button>
            {webglReady && (
              <button
                type="button"
                className={viewSource === "reference" ? "is-active" : ""}
                onClick={() => setViewSource((v) => (v === "3d" ? "reference" : "3d"))}
                title="Toggle Reference Photograph"
              >
                <Camera size={13} />
                <span>{viewSource === "3d" ? "Ref Photo" : "3D Glass"}</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="visual-caption">
        <span>NATURE&apos;S BEST</span>
        <span className="caption-divider" />
        <span>{capacityLabel}</span>
        {mode === "inspection" && (
          <>
            <span className="caption-divider" />
            <span>DRAG 360° · SCROLL TO ZOOM</span>
          </>
        )}
      </div>
    </div>
  );
}
