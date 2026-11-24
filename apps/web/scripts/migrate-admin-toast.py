"""One-off: migrate admin dashboard useToast -> adminToast."""
import pathlib
import re

root = pathlib.Path(__file__).resolve().parents[1] / "app" / "dashboard" / "admin"

for path in sorted(root.rglob("*.tsx")):
    text = path.read_text(encoding="utf-8")
    orig = text
    text = re.sub(
        r'import \{ useToast \} from ["\']@/hooks/use-toast["\'];\s*\n',
        'import { adminToast } from "@/lib/admin-toast";\n',
        text,
    )
    text = re.sub(r"const \{ toast \} = useToast\(\);\s*\n", "", text)
    text = text.replace("toast({", "adminToast({")
    if text != orig:
        path.write_text(text, encoding="utf-8")
        print("updated", path.relative_to(root))
