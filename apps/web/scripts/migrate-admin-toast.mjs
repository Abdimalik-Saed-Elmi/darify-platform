import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..", "app", "dashboard", "admin");

function walk(dir, acc = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, acc);
    else if (ent.name.endsWith(".tsx")) acc.push(p);
  }
  return acc;
}

const files = walk(root);
for (const file of files.sort()) {
  let text = fs.readFileSync(file, "utf8");
  const orig = text;
  text = text.replace(
    /import \{ useToast \} from ["']@\/hooks\/use-toast["'];\s*\n/g,
    'import { adminToast } from "@/lib/admin-toast";\n',
  );
  text = text.replace(/const \{ toast \} = useToast\(\);\s*\n/g, "");
  text = text.replace(/toast\(\{/g, "adminToast({");
  if (text !== orig) {
    fs.writeFileSync(file, text, "utf8");
    console.log("updated", path.relative(root, file));
  }
}
