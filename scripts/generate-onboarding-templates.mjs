/**
 * Generates static reference Excel onboarding templates under src/modules/onboarding/templates/
 * aligned 1:1 with excelTemplateGeneratorService schemas.
 */
import fs from "node:fs";
import path from "node:path";
import { resolveFromRoot } from "../src/shared/index.js";
import { excelTemplateGeneratorService } from "../src/modules/onboarding/index.js";

const outDir = resolveFromRoot("src", "modules", "onboarding", "templates");
fs.mkdirSync(outDir, { recursive: true });

for (const domain of ["RETAIL_ECOM", "HOSPITALITY", "RESTAURANT_FOOD", "SALON_WELLNESS"]) {
  const tpl = excelTemplateGeneratorService.generateTemplateWorkbookBuffer(domain);
  const target = path.join(outDir, tpl.filename);
  fs.writeFileSync(target, tpl.buffer);
  console.log(`Generated ${tpl.filename} (${tpl.sheets.length} sheets, ${tpl.buffer.length} bytes)`);
}
