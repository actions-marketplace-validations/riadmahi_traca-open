#!/usr/bin/env node
import { main } from "./main.ts";
import { UsageError } from "./usage.ts";

try {
  const { output, exitCode } = await main(
    process.argv.slice(2),
    process.env,
    process.cwd(),
  );
  console.log(output);
  process.exitCode = exitCode;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
