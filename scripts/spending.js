import { readFileSync, writeFileSync } from "node:fs";
import { fetchSpending } from "../src/spending-feed.js";
// Starting from the current snapshot keeps published shares if a source fails.
const old = JSON.parse(readFileSync("data/spending.json"));
const feed = await fetchSpending(old);
if (Object.values(feed).filter((row) => row.mix).length < 50)
  throw Error("Incomplete spending shares");
if (Object.values(feed).filter((row) => row.partial).length < 40)
  throw Error("Incomplete partial spending shares");
const lost = Object.keys(old).filter((k) => old[k].mix && !feed[k]?.mix);
if (lost.length) throw Error("Spending shares lost: " + lost.join(" "));
writeFileSync("data/spending.json", JSON.stringify(feed) + "\n");
