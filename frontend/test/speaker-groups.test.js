import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fbank, regionsFromProbs, windowsFrom, averageLinkage, segmentsFrom, groupSpeakers, alignLines, SR } from '../src/speaker-groups.js';
import { speaker, addTimedLine, applyGroups, nameGroup, groupSummary, labelledText, groupLabel, groupName, moveLine, mergeGroups, plainText, UNKNOWN, GROUPED, NAMED_GROUP } from '../src/speaker-tags.js';

test('features match the Python reference used in the evaluation (number for number)', () => {
  const ref = JSON.parse(readFileSync(new URL('./fixtures/fbank-reference.json', import.meta.url)));
  const x = Float32Array.from({ length: 8000 }, (_, n) => 0.3 * Math.sin(2 * Math.PI * 440 * n / SR) + 0.2 * Math.sin(2 * Math.PI * 1234 * n / SR + 0.5) * (1 + 0.5 * Math.sin(2 * Math.PI * 3 * n / SR)));
  const f = fbank(x);
  assert.equal(f.frames, ref.frames);
  for (const [row, values] of Object.entries(ref.rows)) {
    values.forEach((v, m) => assert.ok(Math.abs(f.feats[Number(row) * 80 + m] - v) < 2e-3, `frame ${row} bin ${m}: ${f.feats[Number(row) * 80 + m]} vs ${v}`));
  }
  assert.equal(fbank(new Float32Array(100)), null);   // too short for one 25 ms frame
});

test('speech regions, windows and clustering', () => {
  const probs = [...Array(10).fill(0.9), ...Array(10).fill(0.1), ...Array(3).fill(0.9), ...Array(10).fill(0)];
  const regions = regionsFromProbs(probs);
  assert.equal(regions.length, 1);   // the 3-step blip (96 ms) is shorter than the 0.2 s minimum
  assert.ok(Math.abs(regions[0][0]) < 1e-9 && Math.abs(regions[0][1] - (10 * 0.032 + 0.03)) < 1e-9);
  const wins = windowsFrom([[0, 4], [5, 5.2], [6, 6.5]]);
  // 1.5 s windows every 0.75 s, the last one ending at the region's end; pieces under 0.3 s are dropped
  assert.deepEqual(wins.map(w => w.map(v => +v.toFixed(2))), [[0, 1.5], [0.75, 2.25], [1.5, 3], [2.25, 3.75], [2.5, 4], [6, 6.5]]);
  const a = [1, 0, 0], b = [0, 1, 0];
  assert.deepEqual(averageLinkage([a, a, b, b, a], 0.45), [0, 0, 1, 1, 0]);
});

test('segments: two voices become groups 0 and 1 in order of first appearance; a tiny group is folded in', () => {
  const a = Float32Array.from([1, 0, 0]), b = Float32Array.from([0, 1, 0]), cough = Float32Array.from([0.3, 0, 0.95]);
  const wins = [[0, 1.5], [0.75, 2.25], [1.5, 3], [3.5, 5], [4.25, 5.75], [5, 6.5], [7, 7.4]];
  const E = [b, b, b, a, a, a, cough];
  const segs = segmentsFrom(wins, E, [[0, 3], [3.5, 6.5], [7, 7.4]], 8);
  assert.deepEqual(segs.map(s => s.speaker), [0, 1, 1]);   // the 0.4 s "cough" is not a third person: it joins the nearest group
  assert.deepEqual([segs[0].start, segs[0].end, segs[1].start, segs[2].start], [0, 3, 3.5, 7]);
});

test('whole pipeline with stand-in models: speech then two voices', async () => {
  const x = new Float32Array(SR * 6);
  let calls = 0;
  const result = await groupSpeakers(x, {
    runVad: async (chunk, state) => ({ prob: 0.9, state }),
    runEmbedding: async () => (calls++ < 3 ? [2, 0] : [0, 3]),   // first windows sound like one person, the rest like another
  });
  assert.equal(result.speakers, 2);
  assert.equal(result.segments[0].speaker, 0);
  assert.ok(result.segments.at(-1).end > 5.5);
});

test('aligning transcript lines and naming groups (the coach names them; hand tags win)', () => {
  const alex = speaker('Alex Carter', 'p01'), coach = speaker('Coach');
  let lines = addTimedLine([], null, 'Watch the safety at the snap.', 200, 2600);
  lines = addTimedLine(lines, null, 'I saw him rotate late.', 3100, 5000);
  lines = addTimedLine(lines, coach, 'Good, run it again.', 5200, 6400);       // tapped by hand during recording
  lines = addTimedLine(lines, null, '   ', 7000, 7100);                         // empty pieces are ignored
  assert.equal(lines.length, 3);
  assert.deepEqual(lines.map(l => l.source), [GROUPED, GROUPED, 'coach_tag']);
  const segs = [{ speaker: 0, start: 0.1, end: 2.8 }, { speaker: 1, start: 3.0, end: 4.9 }, { speaker: 0, start: 5.1, end: 6.5 }];
  lines = applyGroups(alignLines(lines, segs));
  assert.deepEqual(lines.map(l => l.speaker_label), ['Speaker A', 'Speaker B', 'Coach']);
  assert.deepEqual(groupSummary(lines).map(g => [g.group, g.lines]), [[0, 1], [1, 1]]);
  lines = nameGroup(lines, 1, alex);
  assert.deepEqual([lines[1].speaker_label, lines[1].player_id, lines[1].source], ['Alex Carter', 'p01', NAMED_GROUP]);
  assert.equal(lines[2].speaker_label, 'Coach');   // never overwritten by a group
  lines = nameGroup(lines, 1, null);
  assert.deepEqual([lines[1].speaker_label, lines[1].player_id], ['Speaker B', null]);
  assert.match(labelledText(lines), /\[00:03\] Speaker B: I saw him rotate late\./);
  const lonely = applyGroups(alignLines([{ ...lines[0], start_ms: 60000, end_ms: 61000 }], segs));
  assert.deepEqual([lonely[0].speaker_label, lonely[0].group], [UNKNOWN, null]);   // no voice nearby: stays Unknown
});

test('speaker labels are letters, in order of first appearance', () => {
  assert.deepEqual([0, 1, 2, 4, 25, 26, 27].map(groupLabel), ['Speaker A', 'Speaker B', 'Speaker C', 'Speaker E', 'Speaker Z', 'Speaker AA', 'Speaker AB']);
});

test('renaming, moving a line and merging two speakers keep every label in step', () => {
  const alex = speaker('Alex Carter', 'p01'), coach = speaker('Coach');
  const segs = [{ speaker: 0, start: 0, end: 2 }, { speaker: 1, start: 2, end: 4 }, { speaker: 2, start: 4, end: 6 }, { speaker: 0, start: 6, end: 8 }];
  let lines = ['a', 'b', 'c', 'd'].reduce((ls, t, i) => addTimedLine(ls, null, t, i * 2000 + 100, i * 2000 + 1900), []);
  lines = applyGroups(alignLines(lines, segs));
  assert.deepEqual(lines.map(l => l.speaker_label), ['Speaker A', 'Speaker B', 'Speaker C', 'Speaker A']);
  lines = nameGroup(lines, 0, coach);                                    // rename: every line of A follows
  assert.deepEqual(lines.map(l => l.speaker_label), ['Coach', 'Speaker B', 'Speaker C', 'Coach']);
  assert.deepEqual(groupName(lines, 0), { label: 'Coach', player_id: null });
  lines = moveLine(lines, 2, 0);                                         // line c was really the coach
  assert.deepEqual([lines[2].speaker_label, lines[2].group, lines[2].source], ['Coach', 0, NAMED_GROUP]);
  lines = nameGroup(lines, 1, alex);
  lines = mergeGroups(lines, 0, 1);                                      // "Same person as Speaker B": A's lines take B's name
  assert.deepEqual(lines.map(l => [l.speaker_label, l.group]), [['Alex Carter', 1], ['Alex Carter', 1], ['Alex Carter', 1], ['Alex Carter', 1]]);
  assert.equal(groupSummary(lines).length, 1);
  assert.equal(plainText(lines), 'a b c d');                             // fallback: ordinary text, no speakers
  const unnamed = mergeGroups(applyGroups(alignLines(['x', 'y'].reduce((ls, t, i) => addTimedLine(ls, null, t, i * 2000 + 100, i * 2000 + 1900), []), segs)), 1, 0);
  assert.deepEqual(unnamed.map(l => l.speaker_label), ['Speaker A', 'Speaker A']);
});

test('a dictated piece that spans two voices is flagged so the coach can split it', () => {
  const segs = [{ speaker: 0, start: 0, end: 2 }, { speaker: 1, start: 2, end: 4 }];
  const [both, one] = alignLines([{ start_ms: 0, end_ms: 4000 }, { start_ms: 0, end_ms: 1900 }], segs);
  assert.equal(both.mixed, true);
  assert.equal(one.mixed, false);
});
