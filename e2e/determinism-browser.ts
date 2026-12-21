// Browser-only entry: esbuild bundles it as an IIFE and determinism.spec.ts injects it into a blank page.
import { runGolden, runLaunch, runMirrors } from "./determinism-runs";

Object.assign(globalThis, { tambonfight: { runGolden, runLaunch, runMirrors } });
