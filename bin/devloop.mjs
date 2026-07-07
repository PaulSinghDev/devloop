#!/usr/bin/env node
// Executable shim: register tsx so we can import TypeScript source directly
// (no build step), then run the CLI.
import { register } from "tsx/esm/api";

register();

const { main } = await import("../src/cli.ts");
await main(process.argv);
