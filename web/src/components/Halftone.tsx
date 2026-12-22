import { useEffect, useRef } from 'react';

const CELL = 7;

/** Brightness from 0 to 1 at a point on a stylised H100: a grid of compute clusters between two columns of memory. */
function die(u: number, v: number) {
  if (Math.abs(u) > 1 || Math.abs(v) > 0.78) return 0;
  const memory = Math.abs(u) > 0.74;
  const [columns, rows] = memory ? [1, 3] : [6, 7];
  const x = memory ? (Math.abs(u) - 0.76) / 0.2 : ((u + 0.7) / 1.4) * columns;
  const y = ((v + 0.72) / 1.44) * rows;
  const [cx, cy] = [x - Math.floor(x), y - Math.floor(y)];
  const edge = memory ? 0.07 : 0.12;
  if (x < 0 || x >= columns || y < 0 || y >= rows) return 0.22;
  if (cx < edge || cx > 1 - edge || cy < edge || cy > 1 - edge) return 0.22;
  const noise = Math.sin(Math.floor(x) * 12.9898 + Math.floor(y) * 78.233 + (memory ? 5 : 0)) * 43758.5453;
  return 0.6 + 0.4 * (noise - Math.floor(noise));
}

/** Decorative halftone of a GPU die. Drawn once per size, with no animation. */
export function Halftone() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const draw = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      const context = canvas.getContext('2d');
      if (!context || !width) return;
      const ratio = Math.min(devicePixelRatio, 2);
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.scale(ratio, ratio);
      context.fillStyle = getComputedStyle(canvas).getPropertyValue('--halftone');
      const size = Math.max(width * 0.56, 250);
      const [originX, originY] = [width * 0.66, height * 0.24];
      const [cos, sin] = [Math.cos(-0.32), Math.sin(-0.32)];
      // The pattern gives way before it reaches the headline that follows the canvas.
      const textTop = (canvas.nextElementSibling as HTMLElement | null)?.offsetTop ?? height;
      context.beginPath();
      for (let row = 0, y = 0; y < height + CELL; row++, y += CELL * 0.866) {
        const fade = Math.min(1, Math.max(0, (textTop + 10 - y) / 90));
        for (let x = row % 2 ? CELL / 2 : 0; x < width + CELL; x += CELL) {
          const [dx, dy] = [(x - originX) / size, (y - originY) / size];
          const light = 1 - Math.min(1, Math.hypot(dx * 0.7, dy) * 0.55);
          const radius = Math.sqrt(die(dx * cos - dy * sin, dx * sin + dy * cos) * light * fade + 0.012) * CELL * 0.52;
          context.moveTo(x + radius, y);
          context.arc(x, y, radius, 0, Math.PI * 2);
        }
      }
      context.fill();
    };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  return <canvas ref={ref} aria-hidden="true" />;
}
