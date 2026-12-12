// Node 22.18+ or 24. No browser or simulated key timing needed. The cases
// import src/metro modules whose own imports omit `.ts`: resolve those first
// (B255), then run them.
import { registerHooks } from 'node:module';
registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith('.')) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});
await import('./lib/test-metro-cases.mjs');
