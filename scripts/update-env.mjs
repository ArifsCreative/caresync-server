// Adds settings that are in .env.example but not yet in .env. It never changes a value you filled in.
import console from "node:console";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const settingPattern = /^([A-Z][A-Z0-9_]*)=(.*)$/;
const readLines = (path) => (existsSync(path) ? readFileSync(path, "utf8").split(/\r?\n/) : []);

const lines = readLines(".env");
const indexOf = (name) => lines.findIndex((line) => settingPattern.exec(line)?.[1] === name);
const added = [];

for (const line of readLines(".env.example")) {
  const [, name] = settingPattern.exec(line) ?? [];
  if (!name || indexOf(name) !== -1) continue;
  while (lines.length > 0 && lines.at(-1).trim() === "") lines.pop();
  lines.push(line);
  added.push(name);
}

const secretIndex = indexOf("JWT_SECRET");
if (secretIndex !== -1 && lines[secretIndex].trim() === "JWT_SECRET=") {
  lines[secretIndex] = `JWT_SECRET=${randomBytes(48).toString("hex")}`;
  console.log("Created a private JWT_SECRET.");
}

writeFileSync(".env", `${lines.join("\n").trimEnd()}\n`);
console.log(added.length > 0 ? `Added to .env: ${added.join(", ")}` : "Your .env already has every setting.");
