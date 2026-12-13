// Only the small occupancy mask and the finished walks cross threads. The
// breadth-first fields are temporary and can be discarded with the worker.
import { PlanRoutes } from './planFlows';
import type { Plan } from './stationPlan';

self.onmessage = ({ data }: MessageEvent<Plan>) => {
  const routes = new PlanRoutes(data).prepare();
  self.postMessage({ station: data.station, routes }, { transfer: [routes.open.buffer] });
};
