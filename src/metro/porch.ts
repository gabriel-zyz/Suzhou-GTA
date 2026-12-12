import porchPlan from './porches.json';

export type Porch = 'wave' | 'basin' | 'cut' | 'brick' | 'stone' | 'bay' | 'mall' | 'court' | 'skylight' | 'lift';
// Form, compass bearing walked on the way down, and where photographs show
// them the number of escalators (docs/metro-refs.md).
const plan = porchPlan as unknown as Record<string, [Porch, number, number?]>;
export const porch = (owner: string, number: string) => plan[owner + number]?.[0] ?? 'bay';
export const bearing = (owner: string, number: string) => (-(plan[owner + number]?.[1] ?? 0) * Math.PI) / 180;
export const escalators = (owner: string, number: string) => plan[owner + number]?.[2];
export const uncovered = (kind: Porch) => kind === 'basin' || kind === 'cut';
// The upper landing of an open cut is only 55 cm deep. Move the rendering
// boundary with the first tread so the street and the downward view coincide.
export const headstart = (e: { station: string; number: string }) => (uncovered(porch(e.station, e.number)) ? 3.45 : 0);
