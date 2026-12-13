/**
 * Child-process entry: executes CDN scripts in node:vm and prints the reflected surface as JSON.
 * Runs out-of-process so a hanging or memory-hungry script cannot take down the monitor.
 *
 * argv: <file>                       reflect a single script (the loader)
 *       --host <loader> <host-file>  reflect a host file executed after the loader
 *         [--strings <file>]         office_strings.js, run between the two
 *         [--outlook <platform>]     an Outlook host file: run its init as an Outlook host would
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { extractHostSurface, extractSurface } from "./surface.js";

// A script's own async call fails here, where no host answers it (seen with OneCDN's loader: a Rich API request
// on a Promise nobody catches). The surface is built synchronously and is already complete by then. Left to the
// default, the rejection ends the process while a large result is still going out on the pipe.
process.on("unhandledRejection", () => {});

const read = (file) => ({ filename: path.basename(file), source: readFileSync(file, "utf8") });

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i > 2 ? args[i + 1] : null;
};

let result;
if (args[0] === "--host") {
  const strings = option("--strings");
  result = extractHostSurface(read(args[1]), read(args[2]), undefined, {
    strings: strings ? read(strings) : null,
    outlook: option("--outlook"),
  });
} else {
  result = extractSurface(args.map(read));
}
process.stdout.write(JSON.stringify(result), () => process.exit(0));
