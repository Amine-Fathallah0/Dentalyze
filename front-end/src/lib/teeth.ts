/* Teeth in FDI numbering, quadrant by quadrant in the order a chart shows them:
   the patient's right on the left, incisors at the midline. */
export const ADULT_QUADRANTS = {
  upperRight: [18, 17, 16, 15, 14, 13, 12, 11],
  upperLeft: [21, 22, 23, 24, 25, 26, 27, 28],
  lowerRight: [48, 47, 46, 45, 44, 43, 42, 41],
  lowerLeft: [31, 32, 33, 34, 35, 36, 37, 38],
};

export const CHILD_QUADRANTS = {
  upperRight: [55, 54, 53, 52, 51],
  upperLeft: [61, 62, 63, 64, 65],
  lowerRight: [85, 84, 83, 82, 81],
  lowerLeft: [71, 72, 73, 74, 75],
};

const inOrder = (quadrants: typeof ADULT_QUADRANTS) => Object.values(quadrants).flat().sort((a, b) => a - b);

export const ADULT_TEETH = inOrder(ADULT_QUADRANTS);
export const CHILD_TEETH = inOrder(CHILD_QUADRANTS);

/* The Universal system counts clockwise from the patient's upper right: 1-32
   for adult teeth, A-T for baby teeth. */
const clockwise = (q: typeof ADULT_QUADRANTS) => [
  ...q.upperRight, ...q.upperLeft, ...[...q.lowerLeft].reverse(), ...[...q.lowerRight].reverse(),
];
const UNIVERSAL = new Map<number, string>([
  ...clockwise(ADULT_QUADRANTS).map((tooth, i): [number, string] => [tooth, String(i + 1)]),
  ...clockwise(CHILD_QUADRANTS).map((tooth, i): [number, string] => [tooth, String.fromCharCode(65 + i)]),
]);

export type NumberingSystem = 'FDI' | 'Universal';

export const toothLabel = (tooth: number, system: NumberingSystem): string =>
  system === 'FDI' ? String(tooth) : UNIVERSAL.get(tooth) ?? String(tooth);
