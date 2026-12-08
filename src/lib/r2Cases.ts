export const COLOR_NAMES = ['Đỏ', 'Vàng', 'Xanh lá', 'Xanh dương'] as const;
export const COLOR_SHORT = ['Đ', 'V', 'L', 'D'] as const;
export const COLOR_HEX = ['#e12c38', '#f5cd28', '#20a24b', '#2269da'] as const;

export interface R2Case {
  id: number;
  p: [number, number, number, number];
  m: number;
  cycle: string;
}

const permutations: [number, number, number, number][] = [];

function buildPermutations(pool: number[], current: number[] = []) {
  if (pool.length === 0) {
    if (current.every((val, idx) => val !== idx)) {
      permutations.push(current as [number, number, number, number]);
    }
    return;
  }
  pool.forEach((val, idx) => {
    buildPermutations(
      pool.filter((_, j) => j !== idx),
      [...current, val],
    );
  });
}

buildPermutations([0, 1, 2, 3]);

export const R2_CASES: R2Case[] = permutations.flatMap((p, i) =>
  COLOR_NAMES.map((_, m) => ({
    id: i * 4 + m + 1,
    p,
    m,
    cycle: p.every((v, j) => p[v] === j) ? 'Hai chu trình 2–2' : 'Một chu trình 4',
  })),
);

export const MARKER_POSITIONS: [[number, number], [number, number], [number, number]][] = [
  [
    [111, 73],
    [111, 109],
    [111, 146],
  ],
  [
    [111, 535],
    [111, 573],
    [111, 610],
  ],
  [
    [449, 573],
    [487, 573],
    [525, 573],
  ],
  [
    [650, 109],
    [687, 109],
    [725, 109],
  ],
];

export const METRO_MARKER_POS: [number, number] = [1292, 246];

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function calculateR2Score(params: {
  correct: number;
  wrong: number;
  resets: number;
  elapsed: number;
  depart: boolean;
  metroOK: boolean;
  home: boolean;
}) {
  const valid =
    Number.isInteger(params.correct) &&
    Number.isInteger(params.wrong) &&
    Number.isInteger(params.resets) &&
    params.correct >= 0 &&
    params.wrong >= 0 &&
    params.correct + params.wrong <= 8 &&
    params.resets >= 0 &&
    params.resets <= 5;
  const timeOK = Number.isFinite(params.elapsed) && params.elapsed >= 0 && params.elapsed <= 150;
  const score = valid
    ? 30 * params.correct +
      15 * params.wrong +
      30 * (Number(params.depart) + Number(params.metroOK) + Number(params.home)) +
      50 -
      10 * params.resets
    : 0;
  const pass = valid && timeOK && score === 380 && params.resets === 0;
  return { valid, timeOK, score, pass };
}
