// Renders scenes and joins them. Usage: node make.mjs [scene ids] | node make.mjs join
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';

const ids = JSON.parse(readFileSync('public/timeline.json', 'utf8')).map((s) => s.id);
const asked = process.argv.slice(2);

if (asked[0] !== 'join') {
  const serveUrl = await bundle({ entryPoint: 'src/index.ts' });
  for (const id of asked.length ? asked : ids) {
    const started = Date.now();
    const composition = await selectComposition({ serveUrl, id, browserExecutable: process.env.CHROME });
    await renderMedia({
      serveUrl,
      composition,
      codec: 'h264',
      crf: 12,
      muted: true,
      imageFormat: 'jpeg',
      jpegQuality: 95,
      concurrency: Number(process.env.JOBS ?? 2),
      chromeMode: 'chrome-for-testing',
      browserExecutable: process.env.CHROME,
      outputLocation: `out/${id}.mp4`,
    });
    console.log(id, `${Math.round((Date.now() - started) / 1000)}s`);
  }
}

if (asked[0] === 'join' || !asked.length) {
  const missing = ids.filter((id) => !existsSync(`out/${id}.mp4`));
  if (missing.length) throw new Error(`Not rendered yet: ${missing}`);
  writeFileSync('out/list.txt', ids.map((id) => `file '${id}.mp4'\n`).join(''));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-i', 'out/list.txt', '-i', 'out/voice.wav',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-r', '30',
    '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'medium', '-crf', '18',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', 'demo.mp4'], { stdio: 'inherit' });
}
