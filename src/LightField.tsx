import { useEffect, useRef } from "react";

const COLS: [number, number, number][] = [
  [61, 85, 224],
  [88, 112, 240],
  [120, 142, 250],
  [160, 176, 252],
  [194, 179, 156],
];

export function LightField({ on, burst }: { on: boolean; burst: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onRef = useRef(on);
  const pulseRef = useRef(0);
  onRef.current = on;

  useEffect(() => {
    if (burst === 0) return;
    pulseRef.current = 1;
  }, [burst]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mouse = { x: -9999, y: -9999, on: false };
    let width = 0;
    let height = 0;
    let gap = 11;
    let points: { x: number; y: number }[] = [];
    let frame = 0;

    function build() {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      width = innerWidth;
      height = innerHeight;
      canvas!.width = width * dpr;
      canvas!.height = height * dpr;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      gap = width < 600 ? 9 : 11;
      points = [];
      for (let y = height * 0.78; y < height + gap; y += gap) {
        for (let x = (Math.round(y / gap) % 2) * (gap / 2); x < width + gap; x += gap) {
          points.push({ x, y });
        }
      }
    }

    function draw(now: number) {
      frame = requestAnimationFrame(draw);
      const pulse = pulseRef.current;
      if (!onRef.current && pulse < 0.02) return;
      const t = reduce ? 0 : now / 1000;
      ctx!.clearRect(0, 0, width, height);
      pulseRef.current = pulse * 0.95;
      for (const point of points) {
        const crest =
          height * 0.7 +
          Math.sin(point.x * 0.0045 + t * 0.5) * height * 0.05 +
          Math.sin(point.x * 0.011 - t * 0.35) * height * 0.02;
        const distance = (point.y - crest) / (height * 0.11);
        let value =
          distance < 0
            ? Math.exp(-distance * distance * 2.2)
            : 0.5 + 0.5 * Math.exp(-distance * distance * 0.6);
        value *= 0.65 + 0.35 * Math.sin(point.x * 0.03 + point.y * 0.05 + t * 1.6);
        if (mouse.on) {
          const near = Math.max(0, 1 - Math.hypot(point.x - mouse.x, point.y - mouse.y) / 150);
          value += near * near;
        }
        value = Math.min(1.3, value + pulseRef.current * 0.5);
        if (value < 0.08) continue;
        const size = 0.45 + 1.5 * value;
        const color =
          COLS[point.x / width > 0.86 ? 4 : Math.min(3, Math.floor((point.x / width) * 3.2 + (value > 1 ? 1 : 0)))];
        ctx!.fillStyle = `rgba(${color[0]},${color[1]},${color[2]},${Math.min(0.22, 0.03 + value * 0.12)})`;
        ctx!.beginPath();
        ctx!.moveTo(point.x, point.y - size);
        ctx!.lineTo(point.x + size, point.y);
        ctx!.lineTo(point.x, point.y + size);
        ctx!.lineTo(point.x - size, point.y);
        ctx!.fill();
      }
    }

    function move(event: PointerEvent) {
      mouse.x = event.clientX;
      mouse.y = event.clientY;
      mouse.on = true;
    }

    build();
    frame = requestAnimationFrame(draw);
    addEventListener("resize", build);
    addEventListener("pointermove", move);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("resize", build);
      removeEventListener("pointermove", move);
    };
  }, []);

  return <canvas ref={canvasRef} id="dots" aria-hidden="true" />;
}
