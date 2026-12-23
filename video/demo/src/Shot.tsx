import { Video } from '@remotion/media';
import { AbsoluteFill, Easing, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';

/** The recorded page is 1440 by 810 CSS pixels and fills a 1920 by 1080 frame. */
const UNIT = 1920 / 1440;
/** The app's own colours and typeface, from web/src/styles.css. */
const INK = '#282425';
const PAPER = '#ebe7e3';
const ACCENT = '#e39a78';
const FONT = "'Schibsted Grotesk Variable', sans-serif";

export type ShotProps = {
  id: string;
  dur: number;
  /** [seconds, scale, centre x, centre y, cut without easing] */
  zoom: [number, number, number, number, string?][];
  path: [number, number, number][];
  clicks: [number, number, number][];
  captions: [number, number, string[]][];
  /** Spans in which captions move to the top. */
  top?: [number, number][];
  /** [from, to, text, x, y] in page pixels */
  note?: [number, number, string, number, number][];
  /** When the closing panel appears. */
  end?: number;
};

const EASE = 0.38;
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

/** Keeps the frame inside the recording at every zoom. */
const place = ([, scale, x, y]: ShotProps['zoom'][number]) => ({
  scale,
  x: Math.min(1440 - 720 / scale, Math.max(720 / scale, x)),
  y: Math.min(810 - 405 / scale, Math.max(405 / scale, y)),
});

function camera(zoom: ShotProps['zoom'], t: number) {
  let i = zoom.length - 1;
  while (i > 0 && zoom[i][0] > t) i--;
  const to = place(zoom[i]);
  if (!i || zoom[i][4]) return to;
  const from = place(zoom[i - 1]);
  const k = interpolate(t, [zoom[i][0], zoom[i][0] + EASE], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const mix = (a: number, b: number) => a + (b - a) * k;
  return { scale: mix(from.scale, to.scale), x: mix(from.x, to.x), y: mix(from.y, to.y) };
}

function pointer(path: ShotProps['path'], t: number) {
  let i = path.length - 1;
  while (i > 0 && path[i][0] > t) i--;
  const [t0, x0, y0] = path[i];
  const next = path[i + 1];
  // Points closer than this belong to one movement. A longer gap means the pointer rested.
  if (!next || next[0] - t0 > 0.12) return { x: x0, y: y0 };
  const k = (t - t0) / (next[0] - t0 || 1);
  return { x: x0 + (next[1] - x0) * k, y: y0 + (next[2] - y0) * k };
}

export const Shot = ({ id, zoom, path, clicks, captions, top = [], note = [], end }: ShotProps) => {
  const { fps } = useVideoConfig();
  const t = useCurrentFrame() / fps;
  const view = camera(zoom, t);
  const at = pointer(path, t);
  const caption = captions.find(([from, to]) => t >= from && t < to);
  const high = top.some(([from, to]) => t >= from && t < to);
  const panel = end === undefined ? 0 : interpolate(t, [end, end + 0.35], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });

  return (
    <AbsoluteFill style={{ backgroundColor: INK, fontFamily: FONT, overflow: 'hidden' }}>
      <AbsoluteFill
        style={{
          transformOrigin: '0 0',
          transform: `translate(${960 - view.x * UNIT * view.scale}px, ${540 - view.y * UNIT * view.scale}px) scale(${view.scale})`,
        }}
      >
        <Video src={staticFile(`${id}.mp4`)} muted style={{ width: 1920, height: 1080 }} />
        {clicks.map(([from, x, y]) => {
          const k = interpolate(t, [from, from + 0.5], [0, 1], clamp);
          if (k === 0 || k === 1) return null;
          const size = 24 + 60 * Easing.out(Easing.cubic)(k);
          return (
            <div
              key={from}
              style={{
                position: 'absolute',
                left: x * UNIT - size / 2,
                top: y * UNIT - size / 2,
                width: size,
                height: size,
                borderRadius: '50%',
                border: `3px solid ${ACCENT}`,
                opacity: 1 - k,
              }}
            />
          );
        })}
        <div
          style={{
            position: 'absolute',
            left: at.x * UNIT - 26,
            top: at.y * UNIT - 26,
            width: 52,
            height: 52,
            borderRadius: '50%',
            background: `radial-gradient(circle, ${ACCENT}55, ${ACCENT}00 70%)`,
          }}
        />
        <svg
          width={26}
          height={36}
          viewBox="0 0 13 18"
          style={{ position: 'absolute', left: at.x * UNIT - 2, top: at.y * UNIT - 2, filter: 'drop-shadow(0 2px 3px rgb(0 0 0 / 0.45))' }}
        >
          <path d="M1 1v13.2l3.4-3.1 2.3 5.3 2.3-1-2.3-5.2h4.5z" fill="#fff" stroke="#1b1819" strokeWidth={1.1} strokeLinejoin="round" />
        </svg>
      </AbsoluteFill>

      {note.map(([from, to, text, x, y]) => {
        const k = interpolate(t, [from, from + 0.25, to - 0.2, to], [0, 1, 1, 0], clamp);
        return (
          k > 0 && (
            <div
              key={text}
              style={{
                position: 'absolute',
                left: 960 + (x - view.x) * UNIT * view.scale,
                top: 540 + (y - view.y) * UNIT * view.scale,
                transform: 'translateY(-125%)',
                opacity: k,
                padding: '14px 26px',
                borderRadius: 16,
                background: ACCENT,
                color: INK,
                fontSize: 36,
                fontWeight: 600,
              }}
            >
              {text}
            </div>
          )
        );
      })}

      {end !== undefined && panel > 0 && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 330,
            transform: `translateY(${(1 - panel) * 330}px)`,
            background: INK,
            borderTop: `2px solid ${ACCENT}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 80px',
            color: PAPER,
          }}
        >
          <div>
            <div style={{ fontSize: 92, fontWeight: 560, letterSpacing: '-0.035em', lineHeight: 1.05 }}>Obsura</div>
            <div style={{ fontSize: 42, marginTop: 10 }}>Hedge your compute costs in private.</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 48, fontWeight: 560, color: ACCENT }}>obsura-finance.pages.dev</div>
            <div style={{ fontSize: 32, marginTop: 14, color: '#c4bdb8' }}>Live on BNB testnet. Prices are simulated.</div>
          </div>
        </div>
      )}

      {caption && (
        <div style={{ position: 'absolute', left: 0, right: 0, [high ? 'top' : 'bottom']: 44, display: 'flex', justifyContent: 'center' }}>
          <div
            style={{
              padding: '14px 30px 16px',
              borderRadius: 16,
              background: 'rgb(14 12 13 / 0.86)',
              color: '#fff',
              fontSize: 42,
              fontWeight: 500,
              lineHeight: 1.28,
              textAlign: 'center',
              whiteSpace: 'pre',
            }}
          >
            {caption[2].join('\n')}
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};
