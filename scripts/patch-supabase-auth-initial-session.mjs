#!/usr/bin/env node

// Temporary fix for the detached onAuthStateChange startup task in auth-js
// 2.115.0. Public auth methods and TOKEN_REFRESHED subscribers still reject.
// Remove this patch once an upstream release passes our lifecycle regression.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const supabaseRequire = createRequire(require.resolve("@supabase/supabase-js"));
const root = path.resolve(path.dirname(supabaseRequire.resolve("@supabase/auth-js")), "../..");
const metadata = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
if (metadata.version !== "2.115.0") {
  throw new Error(`Review the initial-session patch for auth-js ${metadata.version}.`);
}

const fingerprints = [
  ["dist/main/GoTrueClient.js", "e4d0e04b094882702e38c587ae783814f15f4a1d226867d0d4b6e493170097a9", "b5c3b9ee9592409fdfea3084c995abdd5e08f4dfb31d5be2ffa13f8f09f86107"],
  ["dist/module/GoTrueClient.js", "67000f06fca9cf6fda0637b73f1fa3b19c9bff32a6e0b308d10e55f5e9260fda", "072f2529dc5ab35fb4fa1790577f543bb789278a861a19ab536f0395f8e4be14"],
  ["src/GoTrueClient.ts", "b673c2a3900877241f96860d602173f7459b4250f95cca44174c6245fd07805c", "1d42ec06570ee99eff76fd49ccfdd08435fb61f4c67fabdf72da033c33abb32d"],
];
const hash = (value) => createHash("sha256").update(value).digest("hex");
const pending = [];
for (const [file, before, after] of fingerprints) {
  const target = path.join(root, file);
  const original = await readFile(target, "utf8");
  if (hash(original) === after) continue;
  if (hash(original) !== before) throw new Error(`Unexpected auth-js contents: ${file}`);
  const typed = file.endsWith(".ts");
  const start = original.indexOf(typed
    ? "    this.stateChangeEmitters.set(id, subscription)"
    : "        this.stateChangeEmitters.set(id, subscription);");
  const end = original.indexOf(typed
    ? "    return { data: { subscription } }"
    : "        return { data: { subscription } };", start);
  let section = original.slice(start, end).replace(
    typed ? "          this._emitInitialSession(id)" : "                    this._emitInitialSession(id);",
    typed
      ? "          this._emitInitialSession(id).catch((error) => {\n            this._debug('#onAuthStateChange()', 'error emitting initial session', error)\n          })"
      : "                    this._emitInitialSession(id).catch((error) => {\n                        this._debug('#onAuthStateChange()', 'error emitting initial session', error);\n                    });",
  );
  section = section.replace(typed ? "    })()" : "        })();", typed
    ? "    })().catch((error) => {\n      this._debug('#onAuthStateChange()', 'error emitting initial session', error)\n    })"
    : "        })().catch((error) => {\n            this._debug('#onAuthStateChange()', 'error emitting initial session', error);\n        });");
  const patched = original.slice(0, start) + section + original.slice(end);
  if (hash(patched) !== after) throw new Error(`Initial-session patch failed verification: ${file}`);
  pending.push([target, patched]);
}
// Validate every entrypoint before changing any file; repeated installs are safe.
for (const [target, patched] of pending) await writeFile(target, patched);
console.log("Verified auth-js 2.115.0 initial-session startup patch.");
