import '@fontsource-variable/schibsted-grotesk';
import { Composition } from 'remotion';

import timeline from '../public/timeline.json';
import { Shot, type ShotProps } from './Shot';

const FPS = 30;

/** One composition per scene, so a change re-renders only that scene. */
export const Root = () => (
  <>
    {(timeline as unknown as ShotProps[]).map((shot) => (
      <Composition
        key={shot.id}
        id={shot.id}
        component={Shot}
        defaultProps={shot}
        width={1920}
        height={1080}
        fps={FPS}
        durationInFrames={Math.round(shot.dur * FPS)}
      />
    ))}
  </>
);
