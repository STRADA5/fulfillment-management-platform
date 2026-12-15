import { defineConfig } from "vite";
import vinext from "vinext";
// Local compatibility build only. Sites supplies its own sites() integration.
// No Site identity, hosting credential or deployment configuration is bundled.
export default defineConfig({ plugins: [vinext()] });
