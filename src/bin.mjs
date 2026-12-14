#!/usr/bin/env node
// Entry point for npx / npm bin links (they run through a symlink, so cli.mjs cannot detect it was invoked).
import { main } from './cli.mjs';

main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
